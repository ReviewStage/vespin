import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  type AgentPullRequestRow,
  readAgentPullRequests,
  readTaskPullRequests,
} from "@repo/database/models/agent-pull-requests";
import {
  type AgentRepositoryEntry,
  readAgentRepositories,
} from "@repo/database/models/agent-repositories";
import type { Agent, WithRepository } from "@repo/database/models/agent-store";
import { readShownWorkspacePicture } from "@repo/database/models/conversation-pictures";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  CONVERSATION_MEDIA_TYPE,
  type ConversationMediaType,
  isAudioType,
  MEDIA_EXTENSION,
} from "@repo/features/conversation-picture-wire";
import { githubRepositoryFullNameSchema } from "@repo/features/github-repositories-wire";
import { INBOX_BOUNDS } from "@repo/features/inbox-wire";
import { linkOf } from "@repo/features/link-grammar";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { type RecordingMark, recordingComparisonLabelSchema } from "@repo/features/recording-wire";
import { escapeHtml, escapePattern } from "@repo/features/text-escape";
import type { GitHubFailure } from "@repo/github";
import {
  ACTION_RESULT_STATUS,
  EXCESS_KEYS,
  isRecord,
  isWireArray,
  isWireString,
  LOWERCASE_UUID_PATTERN,
  repositoryParts,
  sha256Hex,
  type UnparsedWireValue,
} from "@repo/wire";
import { describeWire, readEither } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import { type GitHubBearer, githubRead, readOptional } from "../../github/github-app.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { attachmentBytes } from "../../storage/attachment-bytes.js";
import {
  type BlobStoreFailure,
  PublicBlobStore,
  type PublicBlobStoreValues,
} from "../../storage/blob-store.js";
import type { RenderedComparison } from "../machine/agent-machine.js";
import {
  formatComparisonEvidenceBlock,
  formatRecordingEvidenceBlock,
  recordingPlaceOf,
} from "../recording-burn.js";
import { workspaceStepOf } from "../written-mentions.js";
import { agentRepositoryToken, type CheckoutServices } from "./checkout.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { chosenExtra, listedRepositories } from "./pull-request.js";
import { closingReferences, plainReference } from "./pull-request-closing.js";
import { beforeFooter, withoutFooter } from "./pull-request-footer.js";
import { ASSETS_BRANCH } from "./repository-media.js";

const EVIDENCE_BOUNDS = {
  MAX_LINES: 6,
  MAX_LINE_CHARS: 500,
  MAX_MEDIA: 6,
  MAX_BODY_CHARS: 65_536,
  NAME_HASH_CHARS: 12,
  MAX_SLUG_CHARS: 40,
  COMMIT_ATTEMPTS: 3,
  STILL_WIDTH: 400,
} as const;

const MARK = PRODUCT_NAME.toLowerCase();

const SECTION_MARK = {
  OPEN: `<!-- ${MARK}:checked -->`,
  CLOSE: `<!-- /${MARK}:checked -->`,
} as const;

const SECTION_HEADING = "### How I checked this";

const PICTURE_ID = Schema.String.check(Schema.isPattern(LOWERCASE_UUID_PATTERN));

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
          before_id: Schema.optionalKey(
            describeWire(
              PICTURE_ID,
              `Optional id ${AGENT_TOOL.SHOW_MEDIA} answered for the before recording, a WebM or MP4, to play beside the recording \`id\` names. ` +
                "For a picture's before and after, leave it out and post them as two items, which are drawn side by side.",
            ),
          ),
          before_label: Schema.optionalKey(recordingComparisonLabelSchema),
          after_label: Schema.optionalKey(recordingComparisonLabelSchema),
          caption: describeWire(
            Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(INBOX_BOUNDS.MAX_ALT_CHARS)),
            "What it shows, in one line.",
          ),
        }),
      ).check(Schema.isMaxLength(EVIDENCE_BOUNDS.MAX_MEDIA)),
      `Pictures and recordings shown with ${AGENT_TOOL.SHOW_MEDIA}, by you or another agent of your workspace, by the ids it answered, in the order they are drawn.`,
    ),
  ),
});

type EvidenceInput = typeof evidenceInputSchema.Type;

export const PULL_REQUEST_EVIDENCE_TOOL = {
  name: AGENT_TOOL.POST_PULL_REQUEST_EVIDENCE,
  description:
    "Write the How I checked this section of the description of your pull request, or of one another agent on your task opened, so a reviewer on GitHub sees how you checked it: " +
    "a few short lines of what ran and what you clicked or reproduced, and the pictures and recordings you showed with " +
    `${AGENT_TOOL.SHOW_MEDIA}, by the ids it answered, yours or another agent's of your workspace. Call it once the pull request is open, and again after a push that changes what you checked: ` +
    "each call replaces the section and leaves the rest of the description alone. Pictures on a public repository go to a public file host where one is set up, " +
    `and otherwise only where the repository has a \`${ASSETS_BRANCH}\` branch; whoever can read the repository reads them, the whole world on a public one, and they stay: ` +
    "post only pictures of the change itself on fixture or test data, never a transcript, a Slack message, a customer's or production data, " +
    "a credential, or a window of someone's Mac.",
  inputSchema: evidenceInputSchema,
} as const;

export const EVIDENCE_WORDS = {
  UNREADABLE:
    `Not written: the call needs repository, number, and lines, 1 to ${EVIDENCE_BOUNDS.MAX_LINES} lines of at most ${EVIDENCE_BOUNDS.MAX_LINE_CHARS} characters, ` +
    `and media, where given, at most ${EVIDENCE_BOUNDS.MAX_MEDIA} files, each an id ${AGENT_TOOL.SHOW_MEDIA} answered and a caption.`,
  UNAVAILABLE: "Not written: GitHub could not be reached. The call may be made again.",
  NO_PULL_REQUEST: "Not written: GitHub has no such pull request in that repository.",
  NOT_YOURS:
    "Not written: that pull request is not yours. Write only on a pull request you or another agent on your task opened, in that repository.",
  NOT_SHOWN: `Not written: this id names no picture or recording an agent of your workspace you can read showed with ${AGENT_TOOL.SHOW_MEDIA}:`,
  SOUND: "Not written: a pull request plays no sound clip:",
  NOT_VIDEO_PAIR:
    "Not written: before_id pairs two WebM or MP4 recordings, so both it and id must be one. Post pictures as separate items; two pictures are drawn side by side:",
  TOO_LONG: `Not written: the description would pass GitHub's ${EVIDENCE_BOUNDS.MAX_BODY_CHARS} characters. Write fewer or shorter lines.`,
  NO_ASSETS_BRANCH: `Written in words alone: this repository has no \`${ASSETS_BRANCH}\` branch, so no picture went up. Tell the developer that making one turns pictures on.`,
  NOT_COPIED: `Written in words alone: the pictures could not be put on \`${ASSETS_BRANCH}\`. The call may be made again.`,
  NOT_UPLOADED:
    "Written in words alone: the pictures could not be uploaded. The call may be made again.",
} as const;

export type EvidenceToolResult =
  | {
      readonly status: typeof ACTION_RESULT_STATUS.ACCEPTED;
      readonly url: string;
      readonly posted: number;
      readonly note?: string;
    }
  | { readonly status: typeof ACTION_RESULT_STATUS.REJECTED; readonly reason: string };

export function evidenceRejected(reason: string): EvidenceToolResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

const readInput = readEither(evidenceInputSchema, { excess: EXCESS_KEYS.DROP });

function unreadableReason(input: UnparsedWireValue): string {
  const lines = isRecord(input) && isWireArray(input.lines) ? input.lines : [];
  const lengths = lines.map((line) => (isWireString(line) ? line.trim().length : 0));
  const overlong = lengths.findIndex((length) => length > EVIDENCE_BOUNDS.MAX_LINE_CHARS);

  if (overlong === -1) return EVIDENCE_WORDS.UNREADABLE;

  return `Not written: line ${overlong + 1} is ${lengths[overlong]} characters, past the ${EVIDENCE_BOUNDS.MAX_LINE_CHARS} a line may hold. Shorten it to fit.`;
}

function closingReason(input: EvidenceInput): string | undefined {
  const texts = [
    ...input.lines.map((line, index) => ({ place: `line ${index + 1}`, text: line })),
    ...(input.media ?? []).map((each, index) => ({
      place: `the caption of media ${index + 1}`,
      text: each.caption,
    })),
  ];

  for (const { place, text } of texts) {
    const [reference] = closingReferences(text);

    if (reference !== undefined) {
      return (
        `Not written: ${place} says "${reference.phrase}", which GitHub reads as closing ${reference.repository ?? ""}#${reference.number} ` +
        `when this pull request merges. Write "${plainReference(reference)}" to refer to it.`
      );
    }
  }

  return undefined;
}

const DRAWN = {
  STILL: "still",
  RECORDING: "recording",
  RECORDING_GIF: "recording-gif",
} as const;

type Drawn = (typeof DRAWN)[keyof typeof DRAWN];

const GIF_MEDIA_TYPE = "image/gif";

interface PostedMedia {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly name: string;
  readonly blobName: string;
}

interface RecordingPlace {
  readonly shownBy: Pick<Agent, "id" | "taskId">;
  readonly messageId: string | undefined;
}

interface PostedFile extends PostedMedia {
  readonly drawn: Drawn;
  readonly caption: string;
  readonly place: RecordingPlace;
  readonly marks?: readonly RecordingMark[] | undefined;
  readonly comparison?: {
    readonly beforeMarks: readonly RecordingMark[];
    readonly beforeLabel?: string | undefined;
    readonly afterLabel?: string | undefined;
  };
  readonly preview?: PostedMedia | undefined;
}

const PullRequestSchema = Schema.Struct({
  html_url: Schema.String,
  body: Schema.NullOr(Schema.String),
  head: Schema.Struct({
    ref: Schema.String,
    repo: Schema.NullOr(
      Schema.Struct({
        full_name: Schema.String,
        private: Schema.optionalKey(Schema.Boolean),
      }),
    ),
  }),
  base: Schema.optionalKey(
    Schema.Struct({
      repo: Schema.NullOr(
        Schema.Struct({
          private: Schema.Boolean,
        }),
      ),
    }),
  ),
});

type PullRequestRead = typeof PullRequestSchema.Type;

const ShaSchema = Schema.Struct({ sha: Schema.String });
const RefSchema = Schema.Struct({ object: ShaSchema });
const CommitSchema = Schema.Struct({ tree: ShaSchema });

const UNPROCESSABLE = 422;

function slugOf(caption: string): string {
  const slug = caption
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .slice(0, EVIDENCE_BOUNDS.MAX_SLUG_CHARS)
    .replace(/^-+|-+$/gu, "");

  return slug === "" ? "picture" : slug;
}

function unmarked(text: string): string {
  let rest = text.replace(/\s*\n\s*/gu, " ");

  for (;;) {
    const stripped = rest.replaceAll(SECTION_MARK.OPEN, "").replaceAll(SECTION_MARK.CLOSE, "");

    if (stripped === rest) return stripped;
    rest = stripped;
  }
}

function fileAddress(fullName: string, number: number, name: string): string {
  return `https://github.com/${fullName}/blob/${ASSETS_BRANCH}/pr-${number}/${name}?raw=true`;
}

function publicBlobPath(fullName: string, number: number, blobName: string): string {
  const { owner, repo } = repositoryParts(fullName);

  return `pr-evidence/${owner}/${repo}/pr-${number}/${blobName}`;
}

function isPublicPullRequest(pullRequest: PullRequestRead): boolean {
  return pullRequest.base?.repo?.private === false && pullRequest.head.repo?.private !== true;
}

function itemOf(line: string): string {
  return `- ${unmarked(line)
    .trim()
    .replace(/^[-*]\s+/u, "")}`;
}

function evidenceSection(
  lines: readonly string[],
  files: readonly PostedFile[],
  address: (name: string) => string,
  vespinUrl: (place: RecordingPlace) => string | undefined,
): string {
  const stills = files.flatMap((each) =>
    each.drawn === DRAWN.STILL
      ? [
          `<img src="${address(each.name)}" alt="${escapeHtml(unmarked(each.caption))}" width="${EVIDENCE_BOUNDS.STILL_WIDTH}">`,
        ]
      : [],
  );

  const recordings = files.flatMap((each) =>
    each.drawn === DRAWN.RECORDING || each.drawn === DRAWN.RECORDING_GIF
      ? [
          each.comparison === undefined
            ? formatRecordingEvidenceBlock({
                caption: unmarked(each.caption),
                mediaUrl: address(each.name),
                vespinUrl: vespinUrl(each.place),
                marks: each.marks,
                asGif: each.drawn === DRAWN.RECORDING_GIF,
              })
            : formatComparisonEvidenceBlock({
                caption: unmarked(each.caption),
                videoUrl: address(each.name),
                previewUrl: each.preview === undefined ? undefined : address(each.preview.name),
                vespinUrl: vespinUrl(each.place),
                beforeMarks: each.comparison.beforeMarks,
                afterMarks: each.marks ?? [],
                beforeLabel: each.comparison.beforeLabel,
                afterLabel: each.comparison.afterLabel,
              }),
        ]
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

const STANDING_SECTION = new RegExp(
  `(?<=^|\\n)${escapePattern(SECTION_MARK.OPEN)}\\n[\\s\\S]*?\\n${escapePattern(SECTION_MARK.CLOSE)}(?=\\n|$)`,
  "u",
);

function withEvidenceOnly(body: string, section: string): string {
  if (STANDING_SECTION.test(body)) return body.replace(STANDING_SECTION, () => section);
  const footed = beforeFooter(body, section);

  if (footed !== undefined) return footed;
  const kept = body.trimEnd();

  return kept === "" ? section : `${kept}\n\n${section}`;
}

function withEvidence(body: string, section: string): string {
  const footed = withEvidenceOnly(body, section);

  return footed.length > EVIDENCE_BOUNDS.MAX_BODY_CHARS
    ? withEvidenceOnly(withoutFooter(body), section)
    : footed;
}

const renderedGifOf = (
  door: InboxSandboxDoor | undefined,
  bytes: Uint8Array,
  extension: string,
  marks: readonly RecordingMark[],
): Effect.Effect<Uint8Array | undefined> => {
  if (door === undefined) return Effect.succeed(undefined);

  return Effect.tryPromise(async () => {
    const sandbox = await door();
    const render = sandbox.renderRecordingGif;

    if (render === undefined) return undefined;
    const gif = await render({ bytes, extension, marks });

    return gif !== null && gif.byteLength > 0 ? gif : undefined;
  }).pipe(
    Effect.tapError(() =>
      Effect.logWarning(
        "A pull request recording's animated GIF was not rendered; using fallback.",
      ),
    ),
    Effect.catch(() => Effect.succeed(undefined)),
  );
};

const renderedComparisonOf = (
  door: InboxSandboxDoor | undefined,
  options: {
    readonly beforeBytes: Uint8Array;
    readonly beforeExtension: string;
    readonly beforeMarks: readonly RecordingMark[];
    readonly afterBytes: Uint8Array;
    readonly afterExtension: string;
    readonly afterMarks: readonly RecordingMark[];
    readonly beforeLabel?: string | undefined;
    readonly afterLabel?: string | undefined;
  },
): Effect.Effect<RenderedComparison | undefined> => {
  if (door === undefined) return Effect.succeed(undefined);

  return Effect.tryPromise(async () => {
    const sandbox = await door();
    const render = sandbox.renderComparison;

    if (render === undefined) return undefined;
    const rendered = await render(options);

    return rendered !== null && rendered.video.byteLength > 0 ? rendered : undefined;
  }).pipe(
    Effect.tapError(() =>
      Effect.logWarning("A pull request comparison recording was not rendered; using fallback."),
    ),
    Effect.catch(() => Effect.succeed(undefined)),
  );
};

const postedFiles = /* @__PURE__ */ Effect.fn("web/evidencePostedFiles")(function* (
  reader: { readonly userId: string; readonly organizationId: string },
  input: EvidenceInput,
  sandbox: InboxSandboxDoor | undefined,
): Effect.fn.Return<
  Result.Result<readonly PostedFile[], string>,
  StoreFailure | BlobStoreFailure,
  DatabaseServices
> {
  const files: PostedFile[] = [];

  for (const [index, each] of (input.media ?? []).entries()) {
    const shown = yield* readShownWorkspacePicture(reader, each.id);

    if (Option.isNone(shown)) return Result.fail(`${EVIDENCE_WORDS.NOT_SHOWN} ${each.id}`);
    const { contentType, body, phone, marks, shownBy, messageId } = shown.value;
    const place = { shownBy, messageId };
    const recording = contentType === CONVERSATION_MEDIA_TYPE.WEBM && phone !== undefined;
    const type: ConversationMediaType = recording ? CONVERSATION_MEDIA_TYPE.MP4 : contentType;

    if (isAudioType(type)) return Result.fail(`${EVIDENCE_WORDS.SOUND} ${each.id}`);
    const bytes = yield* attachmentBytes(recording ? phone : body);

    if (Option.isNone(bytes)) return Result.fail(`${EVIDENCE_WORDS.NOT_SHOWN} ${each.id}`);
    const extension = MEDIA_EXTENSION[type];
    const isVideo = type === CONVERSATION_MEDIA_TYPE.MP4 || type === CONVERSATION_MEDIA_TYPE.WEBM;

    if (each.before_id !== undefined && !isVideo) {
      return Result.fail(`${EVIDENCE_WORDS.NOT_VIDEO_PAIR} ${each.id}`);
    }

    if (isVideo && each.before_id !== undefined) {
      const shownBefore = yield* readShownWorkspacePicture(reader, each.before_id);

      if (Option.isNone(shownBefore))
        return Result.fail(`${EVIDENCE_WORDS.NOT_SHOWN} ${each.before_id}`);

      const beforeRec =
        shownBefore.value.contentType === CONVERSATION_MEDIA_TYPE.WEBM &&
        shownBefore.value.phone !== undefined;

      const beforeType: ConversationMediaType = beforeRec
        ? CONVERSATION_MEDIA_TYPE.MP4
        : shownBefore.value.contentType;

      if (isAudioType(beforeType)) return Result.fail(`${EVIDENCE_WORDS.SOUND} ${each.before_id}`);

      if (
        beforeType !== CONVERSATION_MEDIA_TYPE.MP4 &&
        beforeType !== CONVERSATION_MEDIA_TYPE.WEBM
      ) {
        return Result.fail(`${EVIDENCE_WORDS.NOT_VIDEO_PAIR} ${each.before_id}`);
      }

      const beforeBytes = yield* attachmentBytes(
        beforeRec ? shownBefore.value.phone : shownBefore.value.body,
      );

      if (Option.isNone(beforeBytes)) {
        return Result.fail(`${EVIDENCE_WORDS.NOT_SHOWN} ${each.before_id}`);
      }

      const beforeMarks = shownBefore.value.marks ?? [];

      const rendered = yield* renderedComparisonOf(sandbox, {
        beforeBytes: beforeBytes.value,
        beforeExtension: MEDIA_EXTENSION[beforeType],
        beforeMarks,
        afterBytes: bytes.value,
        afterExtension: extension,
        afterMarks: marks ?? [],
        beforeLabel: each.before_label,
        afterLabel: each.after_label,
      });

      const comparison = {
        beforeMarks,
        beforeLabel: each.before_label,
        afterLabel: each.after_label,
      };

      if (rendered !== undefined) {
        const { video, preview } = rendered;
        const slug = slugOf(each.caption);
        const named = `${index + 1}-${slug}`;
        const videoHash = sha256Hex(video).slice(0, EVIDENCE_BOUNDS.NAME_HASH_CHARS);

        const previewHash =
          preview === undefined
            ? undefined
            : sha256Hex(preview).slice(0, EVIDENCE_BOUNDS.NAME_HASH_CHARS);

        files.push({
          bytes: video,
          contentType: CONVERSATION_MEDIA_TYPE.MP4,
          name: `${named}-${videoHash}.mp4`,
          blobName: `${slug}.${videoHash}.mp4`,
          drawn: DRAWN.RECORDING,
          caption: each.caption,
          place,
          marks,
          comparison,
          preview:
            preview === undefined || previewHash === undefined
              ? undefined
              : {
                  bytes: preview,
                  contentType: GIF_MEDIA_TYPE,
                  name: `${named}-${previewHash}.gif`,
                  blobName: `${slug}.${previewHash}.gif`,
                },
        });
        continue;
      }

      const fallbackSlug = slugOf(each.caption);
      const fallbackHash = sha256Hex(bytes.value).slice(0, EVIDENCE_BOUNDS.NAME_HASH_CHARS);

      files.push({
        bytes: bytes.value,
        contentType: type,
        name: `${index + 1}-${fallbackSlug}-${fallbackHash}.${extension}`,
        blobName: `${fallbackSlug}.${fallbackHash}.${extension}`,
        drawn: DRAWN.RECORDING,
        caption: each.caption,
        place,
        marks,
        comparison,
      });
      continue;
    }

    if (isVideo) {
      const gif = yield* renderedGifOf(sandbox, bytes.value, extension, marks ?? []);

      if (gif !== undefined) {
        const slug = slugOf(each.caption);
        const hash = sha256Hex(gif).slice(0, EVIDENCE_BOUNDS.NAME_HASH_CHARS);

        files.push({
          bytes: gif,
          contentType: GIF_MEDIA_TYPE,
          name: `${index + 1}-${slug}-${hash}.gif`,
          blobName: `${slug}.${hash}.gif`,
          drawn: DRAWN.RECORDING_GIF,
          caption: each.caption,
          place,
          marks,
        });
        continue;
      }
    }

    const slug = slugOf(each.caption);
    const hash = sha256Hex(bytes.value).slice(0, EVIDENCE_BOUNDS.NAME_HASH_CHARS);

    files.push({
      bytes: bytes.value,
      contentType: type,
      name: `${index + 1}-${slug}-${hash}.${extension}`,
      blobName: `${slug}.${hash}.${extension}`,
      drawn: isVideo ? DRAWN.RECORDING : DRAWN.STILL,
      caption: each.caption,
      place,
      ...(isVideo && marks !== undefined ? { marks } : undefined),
    });
  }

  return Result.succeed(files);
});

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

interface CommittedFile {
  readonly path: string;
  readonly sha: string;
}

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

  return yield* moved.pipe(
    Effect.as(true),
    Effect.catchTag("GitHubRejected", (rejected) =>
      rejected.status === UNPROCESSABLE && attempt < EVIDENCE_BOUNDS.COMMIT_ATTEMPTS
        ? commitOnHead(bearer, fullName, number, files, attempt + 1)
        : Effect.fail(rejected),
    ),
  );
});

const commitFiles = /* @__PURE__ */ Effect.fn("web/evidenceCommitFiles")(function* (
  bearer: GitHubBearer,
  fullName: string,
  number: number,
  files: readonly PostedFile[],
): Effect.fn.Return<boolean, GitHubFailure> {
  if (Option.isNone(yield* assetsHead(bearer, fullName))) return false;

  const committed = yield* Effect.forEach(
    files.flatMap((file) => (file.preview === undefined ? [file] : [file, file.preview])),
    (file) =>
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

interface UploadedMedia {
  readonly addresses: ReadonlyMap<string, string>;
  readonly note?: string;
}

const uploadPublicFiles = /* @__PURE__ */ Effect.fn("web/evidenceUploadPublicFiles")(function* (
  publicBlobs: PublicBlobStoreValues,
  fullName: string,
  number: number,
  files: readonly PostedFile[],
): Effect.fn.Return<UploadedMedia> {
  const entries = files.flatMap((file) =>
    file.preview === undefined ? [file] : [file, file.preview],
  );

  return yield* Effect.forEach(entries, (file) =>
    publicBlobs
      .put(publicBlobPath(fullName, number, file.blobName), file.bytes, file.contentType)
      .pipe(Effect.map((url): readonly [string, string] => [file.name, url])),
  ).pipe(
    Effect.map((pairs): UploadedMedia => ({ addresses: new Map(pairs) })),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `A pull request's pictures were not uploaded to public blob storage: ${failure.reason}`,
        ),
        { addresses: new Map<string, string>(), note: EVIDENCE_WORDS.NOT_UPLOADED },
      ),
    ),
  );
});

function uploadEvidenceMedia(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
  files: readonly PostedFile[],
  publicBlobs: PublicBlobStoreValues | undefined,
): Effect.Effect<UploadedMedia> {
  if (files.length === 0) return Effect.succeed({ addresses: new Map<string, string>() });

  if (publicBlobs !== undefined) {
    return uploadPublicFiles(publicBlobs, fullName, number, files);
  }

  return Effect.map(copiedNote(bearer, fullName, number, files), (note) => ({
    addresses: new Map<string, string>(),
    ...(note === undefined ? undefined : { note }),
  }));
}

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

const writeEvidence = /* @__PURE__ */ Effect.fn("web/writeEvidence")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  input: EvidenceInput,
  extra: AgentRepositoryEntry | undefined,
  sandbox: InboxSandboxDoor | undefined,
): Effect.fn.Return<EvidenceToolResult, never, CheckoutServices | DatabaseServices> {
  const minted = yield* Effect.result(agentRepositoryToken(target, agent, extra?.repository));

  if (Result.isFailure(minted)) return evidenceRejected(`Not written: ${minted.failure.reason}`);
  const { bearer, fullName } = minted.success;
  const read = yield* Effect.result(readPullRequest(bearer, fullName, input.number));

  if (Result.isFailure(read)) return evidenceRejected(EVIDENCE_WORDS.UNAVAILABLE);

  if (Option.isNone(read.success)) return evidenceRejected(EVIDENCE_WORDS.NO_PULL_REQUEST);

  const linked = yield* Effect.result(
    Effect.tapError(
      agent.taskId === null
        ? readAgentPullRequests(target.userId, agent.id)
        : readTaskPullRequests(target.userId, agent.taskId),
      logStoreFailure,
    ),
  );

  if (Result.isFailure(linked)) return evidenceRejected(EVIDENCE_WORDS.UNAVAILABLE);

  const branch = extra === undefined ? agent.branch : extra.headBranch;
  const asked = { fullName, number: input.number };

  if (!isOwnPullRequest(read.success.value, asked, branch, linked.success)) {
    return evidenceRejected(EVIDENCE_WORDS.NOT_YOURS);
  }

  const files = yield* Effect.result(
    postedFiles({ userId: target.userId, organizationId: agent.organizationId }, input, sandbox),
  );

  if (Result.isFailure(files)) {
    yield* logStoreFailure(files.failure);

    return evidenceRejected(EVIDENCE_WORDS.UNAVAILABLE);
  }

  const named = files.success;

  if (Result.isFailure(named)) return evidenceRejected(named.failure);

  const step = yield* workspaceStepOf(target.userId, agent.organizationId).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );

  const vespinUrl = (place: RecordingPlace) =>
    step === undefined ? undefined : linkOf(recordingPlaceOf(place.shownBy, place.messageId), step);

  const sectionWith = (
    posted: readonly PostedFile[],
    addresses: ReadonlyMap<string, string> = new Map(),
  ) =>
    evidenceSection(
      input.lines,
      posted,
      (name) => addresses.get(name) ?? fileAddress(fullName, input.number, name),
      vespinUrl,
    );

  if (
    withEvidence(read.success.value.body ?? "", sectionWith(named.success)).length >
    EVIDENCE_BOUNDS.MAX_BODY_CHARS
  ) {
    return evidenceRejected(EVIDENCE_WORDS.TOO_LONG);
  }

  const publicBlobs = yield* PublicBlobStore;
  const usePublicBlobs = publicBlobs.configured && isPublicPullRequest(read.success.value);

  const uploaded = yield* uploadEvidenceMedia(
    bearer,
    fullName,
    input.number,
    named.success,
    usePublicBlobs ? publicBlobs : undefined,
  );

  const posted = uploaded.note === undefined ? named.success : [];

  const written = yield* writeDescription(
    bearer,
    fullName,
    input.number,
    sectionWith(posted, uploaded.addresses),
  );

  if (Result.isFailure(written)) return evidenceRejected(written.failure);

  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    url: written.success,
    posted: posted.length,
    ...(uploaded.note === undefined ? undefined : { note: uploaded.note }),
  };
});

export const postPullRequestEvidence = /* @__PURE__ */ Effect.fn("web/postPullRequestEvidence")(
  function* (
    target: ConversationTarget,
    agent: WithRepository<Agent>,
    input: UnparsedWireValue,
    sandbox?: InboxSandboxDoor,
  ): Effect.fn.Return<EvidenceToolResult, never, CheckoutServices | DatabaseServices> {
    const read = readInput(input);

    if (Result.isFailure(read)) return evidenceRejected(unreadableReason(input));
    const closing = closingReason(read.success);

    if (closing !== undefined) return evidenceRejected(closing);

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

    return yield* writeEvidence(target, agent, read.success, chosen.success, sandbox);
  },
);
