import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  type AgentPullRequestRow,
  readAgentPullRequests,
} from "@repo/database/models/agent-pull-requests";
import {
  type AgentRepositoryEntry,
  readAgentRepositories,
} from "@repo/database/models/agent-repositories";
import type { Agent, WithRepository } from "@repo/database/models/agent-store";
import { readShownConversationPicture } from "@repo/database/models/conversation-pictures";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  CONVERSATION_MEDIA_TYPE,
  type ConversationMediaType,
} from "@repo/features/conversation-picture-wire";
import { githubRepositoryFullNameSchema } from "@repo/features/github-repositories-wire";
import { INBOX_BOUNDS } from "@repo/features/inbox-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { GitHubFailure } from "@repo/github";
import { ACTION_RESULT_STATUS, EXCESS_KEYS, type UnparsedWireValue } from "@repo/wire";
import { describeWire, readEither } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import {
  type GitHubBearer,
  githubRead,
  readOptional,
  repositoryParts,
} from "../../github/github-app.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { attachmentBytes } from "../../storage/attachment-bytes.js";
import { sha256Hex } from "../../storage/attachment-keeps.js";
import type { BlobStoreFailure } from "../../storage/blob-store.js";
import { agentRepositoryToken, type CheckoutServices } from "./checkout.js";
import { chosenExtra, listedRepositories } from "./pull-request.js";

/**
 * pull-request-evidence.ts -- the coding agent's `post_pull_request_evidence` tool: a short "How I checked this" section written into its pull request's description, with the pictures and recordings it already showed.
 *
 * The agent names the pull request, a few lines of what ran and what it
 * clicked or reproduced, and the pictures by the ids `show_media` answered
 * in its own transcript. Nothing else beside a transcript may go out: a
 * browser's screenshot, a window of a member's Mac, a file a line handed the
 * agent, or another conversation's picture reads as none
 * (`readShownConversationPicture`), so nothing reaches GitHub that the
 * transcript did not show its members first. A sound clip goes nowhere,
 * since a pull request plays none.
 *
 * Its pictures go to the repository's `pr-assets` branch under
 * `pr-<number>/`, in one commit through GitHub's Git Data API on the token
 * the agent pushes with, and only where that branch already stands: a
 * repository without one has its section in words alone, and the agent is
 * told, since a branch made unasked could start the repository's own
 * builds. A file there is read by whoever reads the repository, publicly on
 * a public one, and stays in its history. A still is drawn in the section;
 * a recording is linked, its MP4 copy where one is kept, since GitHub plays
 * no video a repository holds.
 *
 * The pull request is the agent's own, opened from the branch it works on
 * in that repository or one it opened before and is still linked to; a
 * teammate's is refused, though the token reaches it.
 * Each file's name carries its bytes' hash, so a picture never changes
 * under an address a description already draws. The section stands
 * between two hidden marks, each on a line of its own, so a later call
 * replaces it whole, a mark quoted in the words is never taken for one, and
 * the rest of the description stands as it was written, read again just
 * before the write so an edit saved while the pictures went up is kept. A copy
 * that fails still writes the words, and says the pictures did not go up; a
 * pull request that cannot be read or edited writes nothing.
 */

/** What the section holds, and GitHub's bound on a description. */
const EVIDENCE_BOUNDS = {
  MAX_LINES: 6,
  MAX_LINE_CHARS: 300,
  MAX_MEDIA: 6,
  MAX_BODY_CHARS: 65_536,
  /** How much of a file's hash its name carries. */
  NAME_HASH_CHARS: 12,
  /** The most of a caption a file's name carries. */
  MAX_SLUG_CHARS: 40,
  /** How many times a commit is made again where another push moved the branch first. */
  COMMIT_ATTEMPTS: 3,
  /** The width each still is drawn at, so a set stands side by side. */
  STILL_WIDTH: 400,
} as const;

/** The branch a pull request's pictures stand on (`AGENTS.md`). */
const ASSETS_BRANCH = "pr-assets";

const MARK = PRODUCT_NAME.toLowerCase();

/** The hidden marks the section stands between. */
const SECTION_MARK = {
  OPEN: `<!-- ${MARK}:checked -->`,
  CLOSE: `<!-- /${MARK}:checked -->`,
} as const;

const SECTION_HEADING = "### How I checked this";

/** An id as the service mints one: a UUID in lower case. */
const PICTURE_ID = Schema.String.check(
  Schema.isPattern(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u),
);

const evidenceInputSchema = Schema.Struct({
  repository: describeWire(
    githubRepositoryFullNameSchema,
    "The repository the pull request is in, as owner/name: your own, or another you work in beside it.",
  ),
  number: describeWire(Schema.Int.check(Schema.isGreaterThan(0)), "The pull request's number."),
  lines: describeWire(
    Schema.Array(
      Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(EVIDENCE_BOUNDS.MAX_LINE_CHARS)),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(EVIDENCE_BOUNDS.MAX_LINES)),
    "What you checked, one short Markdown line each: the tests and checks you ran and what they said, what you clicked through or reproduced, and what you left to CI.",
  ),
  media: Schema.optionalKey(
    describeWire(
      Schema.Array(
        Schema.Struct({
          id: describeWire(PICTURE_ID, `The id ${AGENT_TOOL.SHOW_MEDIA} answered for the file.`),
          caption: describeWire(
            Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(INBOX_BOUNDS.MAX_ALT_CHARS)),
            "What it shows, in one line.",
          ),
        }),
      ).check(Schema.isMaxLength(EVIDENCE_BOUNDS.MAX_MEDIA)),
      `Pictures and recordings you showed with ${AGENT_TOOL.SHOW_MEDIA} in this transcript, by the ids it answered, in the order they are drawn.`,
    ),
  ),
});

type EvidenceInput = typeof evidenceInputSchema.Type;

/** The tool as a coding agent is offered it: its name, its words, and its input. */
export const PULL_REQUEST_EVIDENCE_TOOL = {
  name: AGENT_TOOL.POST_PULL_REQUEST_EVIDENCE,
  description:
    "Write the How I checked this section of your pull request's description, so a reviewer on GitHub sees how you checked it: " +
    "a few short lines of what ran and what you clicked or reproduced, and the pictures and recordings you showed with " +
    `${AGENT_TOOL.SHOW_MEDIA}, by the ids it answered. Call it once the pull request is open, and again after a push that changes what you checked: ` +
    "each call replaces the section and leaves the rest of the description alone. Pictures go up only where the repository has a " +
    `\`${ASSETS_BRANCH}\` branch, where whoever can read the repository reads them, the whole world on a public one, and they stay in its history: ` +
    "post only pictures of the change itself on fixture or test data, never a transcript, a Slack message, a customer's or production data, " +
    "a credential, or a window of someone's Mac.",
  inputSchema: evidenceInputSchema,
} as const;

/** Why a call wrote nothing, or what of it did not go up, in the words the model reads. */
export const EVIDENCE_WORDS = {
  UNREADABLE:
    `Not written: the call needs repository, number, and lines, 1 to ${EVIDENCE_BOUNDS.MAX_LINES} lines of at most ${EVIDENCE_BOUNDS.MAX_LINE_CHARS} characters, ` +
    `and media, where given, at most ${EVIDENCE_BOUNDS.MAX_MEDIA} files, each an id ${AGENT_TOOL.SHOW_MEDIA} answered and a caption.`,
  UNAVAILABLE: "Not written: GitHub could not be reached. The call may be made again.",
  NO_PULL_REQUEST: "Not written: GitHub has no such pull request in that repository.",
  NOT_YOURS:
    "Not written: that pull request is not yours. Write only on a pull request opened from the branch you work on, in that repository.",
  NOT_SHOWN: `Not written: this id names no picture or recording you showed with ${AGENT_TOOL.SHOW_MEDIA} in this transcript:`,
  SOUND: "Not written: a pull request plays no sound clip:",
  TOO_LONG: `Not written: the description would pass GitHub's ${EVIDENCE_BOUNDS.MAX_BODY_CHARS} characters. Write fewer or shorter lines.`,
  NO_ASSETS_BRANCH: `Written in words alone: this repository has no \`${ASSETS_BRANCH}\` branch, so no picture went up. Tell the developer that making one turns pictures on.`,
  NOT_COPIED: `Written in words alone: the pictures could not be put on \`${ASSETS_BRANCH}\`. The call may be made again.`,
} as const;

/** What a call answers. */
export type EvidenceToolResult =
  | {
      readonly status: typeof ACTION_RESULT_STATUS.ACCEPTED;
      readonly url: string;
      /** How many pictures and recordings the section draws. */
      readonly posted: number;
      readonly note?: string;
    }
  | { readonly status: typeof ACTION_RESULT_STATUS.REJECTED; readonly reason: string };

export function evidenceRejected(reason: string): EvidenceToolResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

const readInput = readEither(evidenceInputSchema, { excess: EXCESS_KEYS.DROP });

/** The extension a file of each type is named with on the branch. */
const EXTENSION = {
  [CONVERSATION_MEDIA_TYPE.PNG]: "png",
  [CONVERSATION_MEDIA_TYPE.JPEG]: "jpg",
  [CONVERSATION_MEDIA_TYPE.WEBP]: "webp",
  [CONVERSATION_MEDIA_TYPE.MP4]: "mp4",
  [CONVERSATION_MEDIA_TYPE.WEBM]: "webm",
} as const;

type PostedType = keyof typeof EXTENSION;

/** Whether a file of the type goes up: a still or a recording, never a sound clip. */
function isPostedType(type: ConversationMediaType): type is PostedType {
  return Object.hasOwn(EXTENSION, type);
}

/** How a posted file is drawn in the section. */
const DRAWN = { STILL: "still", RECORDING: "recording" } as const;

type Drawn = (typeof DRAWN)[keyof typeof DRAWN];

/** One file to post: its bytes, its name on the branch, how it is drawn, and its caption. */
interface PostedFile {
  readonly bytes: Uint8Array;
  readonly name: string;
  readonly drawn: Drawn;
  readonly caption: string;
}

/** A pull request as the call reads it: its address and its description. */
const PullRequestSchema = Schema.Struct({
  html_url: Schema.String,
  body: Schema.NullOr(Schema.String),
  head: Schema.Struct({
    ref: Schema.String,
    repo: Schema.NullOr(Schema.Struct({ full_name: Schema.String })),
  }),
});

type PullRequestRead = typeof PullRequestSchema.Type;

const ShaSchema = Schema.Struct({ sha: Schema.String });
const RefSchema = Schema.Struct({ object: ShaSchema });
const CommitSchema = Schema.Struct({ tree: ShaSchema });

/** GitHub's word for a ref update that is no fast-forward, or a request it refused. */
const UNPROCESSABLE = 422;

/** The caption as a file name's words: lower case, letters and digits, joined by hyphens. */
function slugOf(caption: string): string {
  const slug = caption
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .slice(0, EVIDENCE_BOUNDS.MAX_SLUG_CHARS)
    .replace(/^-+|-+$/gu, "");

  return slug === "" ? "picture" : slug;
}

/** Text as an HTML attribute's value carries it. */
function attributeText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/** The text on one line and without the section's marks, stripped until none stands, so words the agent wrote never end the section early on a later call. */
function unmarked(text: string): string {
  let rest = text.replace(/\s*\n\s*/gu, " ");

  for (;;) {
    const stripped = rest.replaceAll(SECTION_MARK.OPEN, "").replaceAll(SECTION_MARK.CLOSE, "");

    if (stripped === rest) return stripped;
    rest = stripped;
  }
}

/** Text as a Markdown link's words carry it. */
function linkText(text: string): string {
  return unmarked(text).replace(/[[\]\\]/gu, (each) => `\\${each}`);
}

/** Where a file posted on the branch is read: GitHub's own address, which a private repository answers whoever may read it. */
function fileAddress(fullName: string, number: number, name: string): string {
  return `https://github.com/${fullName}/blob/${ASSETS_BRANCH}/pr-${number}/${name}?raw=true`;
}

/** A line as a list item: one line, without a list mark of its own. */
function itemOf(line: string): string {
  return `- ${unmarked(line)
    .trim()
    .replace(/^[-*]\s+/u, "")}`;
}

/** The section, its marks around it: the lines as a list, the stills side by side, then each recording as a link. */
function evidenceSection(
  lines: readonly string[],
  files: readonly PostedFile[],
  address: (name: string) => string,
): string {
  const stills = files.flatMap((each) =>
    each.drawn === DRAWN.STILL
      ? [
          `<img src="${address(each.name)}" alt="${attributeText(unmarked(each.caption))}" width="${EVIDENCE_BOUNDS.STILL_WIDTH}">`,
        ]
      : [],
  );

  const recordings = files.flatMap((each) =>
    each.drawn === DRAWN.RECORDING
      ? [`▶ [Recording: ${linkText(each.caption)}](${address(each.name)})`]
      : [],
  );

  const blocks = [
    SECTION_HEADING,
    lines.map(itemOf).join("\n"),
    ...(stills.length === 0 ? [] : [stills.join(" ")]),
    ...recordings,
  ];

  return [SECTION_MARK.OPEN, ...blocks, SECTION_MARK.CLOSE].join("\n\n");
}

/** The section a description holds: its opening mark and its closing one each standing on a line of its own, so a mark quoted in the words, such as in code, is never taken for one. */
const STANDING_SECTION = new RegExp(
  `(?<=^|\\n)${escapedPattern(SECTION_MARK.OPEN)}\\n[\\s\\S]*?\\n${escapedPattern(SECTION_MARK.CLOSE)}(?=\\n|$)`,
  "u",
);

/** The text as a regular expression matches it, every character taken as it is. */
function escapedPattern(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/** The description with the section in place of the one it holds, or after it where it holds none. */
function withEvidence(body: string, section: string): string {
  if (STANDING_SECTION.test(body)) return body.replace(STANDING_SECTION, () => section);
  const kept = body.trimEnd();

  return kept === "" ? section : `${kept}\n\n${section}`;
}

/**
 * Each named file as it goes up, read from what the transcript showed: a
 * still as it is, a recording as its MP4 copy where one is kept; or the
 * sentence refusing the call, before anything is written, where an id
 * names nothing the transcript showed or names a sound clip.
 */
const postedFiles = /* @__PURE__ */ Effect.fn("web/evidencePostedFiles")(function* (
  target: ConversationTarget,
  input: EvidenceInput,
): Effect.fn.Return<
  Result.Result<readonly PostedFile[], string>,
  StoreFailure | BlobStoreFailure,
  DatabaseServices
> {
  const files: PostedFile[] = [];

  for (const [index, each] of (input.media ?? []).entries()) {
    const shown = yield* readShownConversationPicture(target.conversationId, each.id);

    if (Option.isNone(shown)) return Result.fail(`${EVIDENCE_WORDS.NOT_SHOWN} ${each.id}`);
    const { contentType, body, phone } = shown.value;
    const recording = contentType === CONVERSATION_MEDIA_TYPE.WEBM && phone !== undefined;
    const type: ConversationMediaType = recording ? CONVERSATION_MEDIA_TYPE.MP4 : contentType;

    if (!isPostedType(type)) return Result.fail(`${EVIDENCE_WORDS.SOUND} ${each.id}`);
    const bytes = yield* attachmentBytes(recording ? phone : body);

    if (Option.isNone(bytes)) return Result.fail(`${EVIDENCE_WORDS.NOT_SHOWN} ${each.id}`);
    const extension = EXTENSION[type];

    files.push({
      bytes: bytes.value,
      // Note that the name carries the bytes' hash, because a file at an address a description already draws must never change under it.
      name: `${index + 1}-${slugOf(each.caption)}-${sha256Hex(bytes.value).slice(0, EVIDENCE_BOUNDS.NAME_HASH_CHARS)}.${extension}`,
      drawn:
        type === CONVERSATION_MEDIA_TYPE.MP4 || type === CONVERSATION_MEDIA_TYPE.WEBM
          ? DRAWN.RECORDING
          : DRAWN.STILL,
      caption: each.caption,
    });
  }

  return Result.succeed(files);
});

/** The commit `pr-assets` stands at, or none where the repository has no such branch. */
function assetsHead(bearer: GitHubBearer, fullName: string) {
  return readOptional(
    githubRead(
      bearer.client.request("GET /repos/{owner}/{repo}/git/ref/{ref}", {
        ...repositoryParts(fullName),
        ref: `heads/${ASSETS_BRANCH}`,
      }),
      RefSchema,
    ),
  ).pipe(Effect.map(Option.map((ref) => ref.object.sha)));
}

/** One file of the commit: its path on the branch and the blob GitHub holds its bytes in. */
interface CommittedFile {
  readonly path: string;
  readonly sha: string;
}

/**
 * The commit holding the files, made on the commit `pr-assets` stands at and
 * moved onto the branch as a fast-forward, made again on the branch's new
 * head where another push moved it first; false where the repository has no
 * such branch.
 */
const commitOnHead = /* @__PURE__ */ Effect.fn("web/evidenceCommit")(function* (
  bearer: GitHubBearer,
  fullName: string,
  number: number,
  files: readonly CommittedFile[],
  attempt = 1,
): Effect.fn.Return<boolean, GitHubFailure> {
  const parts = repositoryParts(fullName);
  const head = yield* assetsHead(bearer, fullName);

  if (Option.isNone(head)) return false;

  const parent = yield* githubRead(
    bearer.client.request("GET /repos/{owner}/{repo}/git/commits/{commit_sha}", {
      ...parts,
      commit_sha: head.value,
    }),
    CommitSchema,
  );

  const tree = yield* githubRead(
    bearer.client.request("POST /repos/{owner}/{repo}/git/trees", {
      ...parts,
      base_tree: parent.tree.sha,
      tree: files.map((file) => ({
        path: file.path,
        mode: "100644" as const,
        type: "blob" as const,
        sha: file.sha,
      })),
    }),
    ShaSchema,
  );

  const commit = yield* githubRead(
    bearer.client.request("POST /repos/{owner}/{repo}/git/commits", {
      ...parts,
      message: `chore: add pictures for pr ${number} [skip ci]`,
      tree: tree.sha,
      parents: [head.value],
    }),
    ShaSchema,
  );

  const moved = bearer.client.request("PATCH /repos/{owner}/{repo}/git/refs/{ref}", {
    ...parts,
    ref: `heads/${ASSETS_BRANCH}`,
    sha: commit.sha,
    force: false,
  });

  // Note that GitHub refuses a move that is no fast-forward with a 422, because another push moved the branch first.
  return yield* moved.pipe(
    Effect.as(true),
    Effect.catchTag("GitHubRejected", (rejected) =>
      rejected.status === UNPROCESSABLE && attempt < EVIDENCE_BOUNDS.COMMIT_ATTEMPTS
        ? commitOnHead(bearer, fullName, number, files, attempt + 1)
        : Effect.fail(rejected),
    ),
  );
});

/**
 * Every file put on `pr-assets` under `pr-<number>/` in one commit: the
 * branch looked for first, so a repository without one is sent no bytes,
 * then each file's blob made once, however many times the commit is made
 * again; false where the repository has no such branch.
 */
const commitFiles = /* @__PURE__ */ Effect.fn("web/evidenceCommitFiles")(function* (
  bearer: GitHubBearer,
  fullName: string,
  number: number,
  files: readonly PostedFile[],
): Effect.fn.Return<boolean, GitHubFailure> {
  if (Option.isNone(yield* assetsHead(bearer, fullName))) return false;

  const committed = yield* Effect.forEach(files, (file) =>
    githubRead(
      bearer.client.request("POST /repos/{owner}/{repo}/git/blobs", {
        ...repositoryParts(fullName),
        content: Buffer.from(file.bytes).toString("base64"),
        encoding: "base64",
      }),
      ShaSchema,
    ).pipe(
      Effect.map((blob): CommittedFile => ({ path: `pr-${number}/${file.name}`, sha: blob.sha })),
    ),
  );

  return yield* commitOnHead(bearer, fullName, number, committed);
});

/**
 * The files put on `pr-assets`, answered as the note the agent is told where
 * none went up: the branch missing, or GitHub failing the copy, which is
 * logged by its kind and leaves the section in words alone.
 */
function copiedNote(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
  files: readonly PostedFile[],
): Effect.Effect<string | undefined> {
  if (files.length === 0) return Effect.succeed(undefined);

  return commitFiles(bearer, fullName, number, files).pipe(
    Effect.map((copied) => (copied ? undefined : EVIDENCE_WORDS.NO_ASSETS_BRANCH)),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `A pull request's pictures were not put on ${ASSETS_BRANCH}: ${failure._tag}`,
        ),
        EVIDENCE_WORDS.NOT_COPIED,
      ),
    ),
  );
}

/** The pull request's address and description, or none where GitHub has no such pull request. */
function readPullRequest(bearer: GitHubBearer, fullName: string, number: number) {
  return readOptional(
    githubRead(
      bearer.client.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", {
        ...repositoryParts(fullName),
        pull_number: number,
      }),
      PullRequestSchema,
    ),
  );
}

/**
 * Whether the pull request is the agent's own: opened, in that repository
 * and not from a fork, from the branch it works on, or one it opened before
 * from another branch and is still linked to (`readAgentPullRequests`); not
 * a teammate's.
 */
function isOwnPullRequest(
  pullRequest: PullRequestRead,
  asked: { readonly fullName: string; readonly number: number },
  branch: string | null,
  linked: readonly AgentPullRequestRow[],
): boolean {
  const lowered = asked.fullName.toLowerCase();
  const { ref } = pullRequest.head;

  if (pullRequest.head.repo?.full_name.toLowerCase() !== lowered) return false;

  return (
    ref === branch ||
    linked.some(
      (each) =>
        each.repository.toLowerCase() === lowered &&
        each.pullRequest.number === asked.number &&
        each.headBranch === ref,
    )
  );
}

/**
 * The description written with the section in place, read again just
 * before, so an edit its author saved while the pictures went up stands;
 * the address answered, or why nothing was written.
 */
const writeDescription = /* @__PURE__ */ Effect.fn("web/evidenceDescription")(function* (
  bearer: GitHubBearer,
  fullName: string,
  number: number,
  section: string,
): Effect.fn.Return<Result.Result<string, string>> {
  const read = yield* Effect.result(readPullRequest(bearer, fullName, number));

  if (Result.isFailure(read)) return Result.fail(EVIDENCE_WORDS.UNAVAILABLE);

  if (Option.isNone(read.success)) return Result.fail(EVIDENCE_WORDS.NO_PULL_REQUEST);
  const pullRequest = read.success.value;
  const body = withEvidence(pullRequest.body ?? "", section);

  if (body.length > EVIDENCE_BOUNDS.MAX_BODY_CHARS) return Result.fail(EVIDENCE_WORDS.TOO_LONG);

  const written = yield* Effect.result(
    bearer.client.request("PATCH /repos/{owner}/{repo}/pulls/{pull_number}", {
      ...repositoryParts(fullName),
      pull_number: number,
      body,
    }),
  );

  if (Result.isFailure(written)) {
    yield* Effect.logWarning(
      `A pull request's description was not written: ${written.failure._tag}`,
    );

    return Result.fail(EVIDENCE_WORDS.UNAVAILABLE);
  }

  return Result.succeed(pullRequest.html_url);
});

/**
 * The section written on the pull request the input names, the agent's own
 * in a repository it works in, on the token it pushes with: its files read
 * first, then held to the description's bound, then put on the branch, then
 * the description written with the section in place.
 */
const writeEvidence = /* @__PURE__ */ Effect.fn("web/writeEvidence")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  input: EvidenceInput,
  extra: AgentRepositoryEntry | undefined,
): Effect.fn.Return<EvidenceToolResult, never, CheckoutServices | DatabaseServices> {
  const minted = yield* Effect.result(agentRepositoryToken(target, agent, extra?.repository));

  if (Result.isFailure(minted)) return evidenceRejected(`Not written: ${minted.failure.reason}`);
  const { bearer, fullName } = minted.success;
  const read = yield* Effect.result(readPullRequest(bearer, fullName, input.number));

  if (Result.isFailure(read)) return evidenceRejected(EVIDENCE_WORDS.UNAVAILABLE);

  if (Option.isNone(read.success)) return evidenceRejected(EVIDENCE_WORDS.NO_PULL_REQUEST);

  const linked = yield* Effect.result(
    Effect.tapError(readAgentPullRequests(target.userId, agent.id), logStoreFailure),
  );

  if (Result.isFailure(linked)) return evidenceRejected(EVIDENCE_WORDS.UNAVAILABLE);

  const branch = extra === undefined ? agent.branch : extra.headBranch;
  const asked = { fullName, number: input.number };

  if (!isOwnPullRequest(read.success.value, asked, branch, linked.success)) {
    return evidenceRejected(EVIDENCE_WORDS.NOT_YOURS);
  }

  const files = yield* Effect.result(postedFiles(target, input));

  if (Result.isFailure(files)) {
    yield* logStoreFailure(files.failure);

    return evidenceRejected(EVIDENCE_WORDS.UNAVAILABLE);
  }

  const named = files.success;

  if (Result.isFailure(named)) return evidenceRejected(named.failure);

  const sectionWith = (posted: readonly PostedFile[]) =>
    evidenceSection(input.lines, posted, (name) => fileAddress(fullName, input.number, name));

  // Note that the description is held to its bound with every picture drawn before any goes up, because a refusal after the copy would leave files on the branch.
  if (
    withEvidence(read.success.value.body ?? "", sectionWith(named.success)).length >
    EVIDENCE_BOUNDS.MAX_BODY_CHARS
  ) {
    return evidenceRejected(EVIDENCE_WORDS.TOO_LONG);
  }

  const note = yield* copiedNote(bearer, fullName, input.number, named.success);
  const posted = note === undefined ? named.success : [];
  const written = yield* writeDescription(bearer, fullName, input.number, sectionWith(posted));

  if (Result.isFailure(written)) return evidenceRejected(written.failure);

  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    url: written.success,
    posted: posted.length,
    ...(note === undefined ? undefined : { note }),
  };
});

/**
 * Runs one call: the input read, the repository it names settled among those
 * the agent works in (`readAgentRepositories`), and the section written
 * there.
 */
export const postPullRequestEvidence = /* @__PURE__ */ Effect.fn("web/postPullRequestEvidence")(
  function* (
    target: ConversationTarget,
    agent: WithRepository<Agent>,
    input: UnparsedWireValue,
  ): Effect.fn.Return<EvidenceToolResult, never, CheckoutServices | DatabaseServices> {
    const read = readInput(input);

    if (Result.isFailure(read)) return evidenceRejected(EVIDENCE_WORDS.UNREADABLE);

    const repositories = yield* Effect.result(
      Effect.tapError(readAgentRepositories(target.userId, agent.id), logStoreFailure),
    );

    if (Result.isFailure(repositories)) return evidenceRejected(EVIDENCE_WORDS.UNAVAILABLE);
    const chosen = chosenExtra(read.success.repository, repositories.success);

    if (Result.isFailure(chosen)) {
      return evidenceRejected(
        `Not written: name the repository as one you work in: ${listedRepositories(repositories.success)}.`,
      );
    }

    return yield* writeEvidence(target, agent, read.success, chosen.success);
  },
);
