import type { DatabaseServices } from "@repo/database/core/query";
import { recordAgentRepositoryHead } from "@repo/database/models/agent-repositories";
import {
  type Agent,
  readAgent,
  recordAgentAuthor,
  updateAgentBranch,
} from "@repo/database/models/agent-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_AUTHOR, type AgentAuthor } from "@repo/features/agent-wire";
import {
  GITHUB_ACCESS,
  githubRepositoryFullNameSchema,
} from "@repo/features/github-repositories-wire";
import { mentionMarkdownLink } from "@repo/features/link-grammar";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  ACTION_RESULT_STATUS,
  EXCESS_KEYS,
  repositoryParts,
  sameRepository,
  type UnparsedWireValue,
} from "@repo/wire";
import { describeWire, readEither } from "@repo/wire/effect";
import { Effect, Option, Predicate, Result, Schema } from "effect";
import {
  recordServerEvent,
  SERVER_EVENT,
  SERVER_PULL_REQUEST_OPENER,
} from "../../events/server-events.js";
import { GitHubApp, type GitHubBearer, githubRead } from "../../github/github-app.js";
import { logStoreFailure } from "../../http/store-failure.js";
import type { SlackBot } from "../../slack/slack-bot.js";
import { CODER_REFUSAL } from "./bounds.js";
import {
  agentRepositoryToken,
  agentRequesters,
  type CheckoutRefused,
  type CheckoutServices,
  readAuthor,
} from "./checkout.js";
import { agentPublished } from "./published.js";
import {
  type ClosingReference,
  closedOpenPullRequest,
  plainReference,
} from "./pull-request-closing.js";
import { footerNamesAgent, pullRequestFooter, withFooter } from "./pull-request-footer.js";

const PULL_REQUEST_BOUNDS = {
  MAX_TITLE_CHARS: 256,
  MAX_BODY_CHARS: 65_536,
  MAX_BRANCH_CHARS: 255,
  MAX_REFUSAL_CHARS: 500,
} as const;

const openPullRequestInputSchema = Schema.Struct({
  head: Schema.Trim.check(
    Schema.isNonEmpty(),
    Schema.isMaxLength(PULL_REQUEST_BOUNDS.MAX_BRANCH_CHARS),
  ),
  title: Schema.Trim.check(
    Schema.isNonEmpty(),
    Schema.isMaxLength(PULL_REQUEST_BOUNDS.MAX_TITLE_CHARS),
  ),
  body: Schema.String.check(Schema.isMaxLength(PULL_REQUEST_BOUNDS.MAX_BODY_CHARS)),
  draft: describeWire(
    Schema.Boolean,
    "false to open it ready for review, as is usual so checks and review start at once; true to open it as a draft.",
  ),
  base: Schema.Trim.check(
    Schema.isNonEmpty(),
    Schema.isMaxLength(PULL_REQUEST_BOUNDS.MAX_BRANCH_CHARS),
  ),
  repository: describeWire(
    githubRepositoryFullNameSchema,
    "The repository to open it in, as owner/name: your own, which your own values in your instructions name, or another your workspace connects.",
  ),
});

type OpenPullRequestInput = typeof openPullRequestInputSchema.Type;

interface PullRequestAsked {
  readonly head: string;
  readonly base: string;
  readonly title: string;
  readonly body: string;
  readonly draft: boolean;
}

const FOOTER_WORDS =
  "ends the description with one line saying where the work started, the agent's page, and who asked for it";

const PRIVATE_FOOTER_WORDS =
  "ends the description with one line linking the agent's page, which only the people who can open your Manager can open, and " +
  "naming who asked for it. Name neither your Manager nor its tasks in the branch, title, or body. That line is one";

const openPullRequestWords = (footer: string) =>
  "Open the pull request for a branch you pushed: head is the branch, body its description in Markdown, and base the branch it " +
  "merges into: the branch your own values name, else the repository's default branch, or the parent's branch for a stacked pull request; " +
  "draft false opens it ready for review, true as a draft. " +
  `Use this rather than \`gh pr create\`: it opens as the member who asked for your work where you write as them, and as ${PRODUCT_NAME}'s GitHub ` +
  `App otherwise, and ${footer}, ` +
  `which ${AGENT_TOOL.POST_PULL_REQUEST_EVIDENCE} keeps last. Where GitHub refuses that member's own access, it opens as the App ` +
  "and the answer says so, and your later pull requests open as the App too; tell the developer, so that member can sign in with GitHub again.";

export const OPEN_PULL_REQUEST_TOOL = {
  name: AGENT_TOOL.OPEN_PULL_REQUEST,
  description: openPullRequestWords(FOOTER_WORDS),
  inputSchema: openPullRequestInputSchema,
} as const;

const PRIVATE_OPEN_PULL_REQUEST_TOOL = {
  ...OPEN_PULL_REQUEST_TOOL,
  description: openPullRequestWords(PRIVATE_FOOTER_WORDS),
} as const;

export function openPullRequestToolOf(privateSide: boolean) {
  return privateSide ? PRIVATE_OPEN_PULL_REQUEST_TOOL : OPEN_PULL_REQUEST_TOOL;
}

const PULL_REQUEST_REFUSAL = {
  UNAVAILABLE: "Not opened: GitHub could not be reached. The call may be made again.",
  RATE_LIMITED:
    "Not opened: GitHub is limiting how fast requests may come. Make the call again in a minute.",
  TOKEN_REFUSED:
    "Not opened: GitHub refused the developer's own GitHub token on this repository. Tell them.",
} as const;

const UNREADABLE_REFUSAL =
  `Not opened: the call needs head, title, body, repository, base, and draft, the title at most ${PULL_REQUEST_BOUNDS.MAX_TITLE_CHARS} characters, ` +
  "repository one your workspace connects, as owner/name, and base the branch it merges into: " +
  "the branch your own values name, else the repository's default branch, or the parent's branch for a stacked pull request, " +
  "and draft false to open it ready for review or true to open it as a draft.";

export function ownRepository(agent: Agent, named: string, fullName: string): boolean {
  return sameRepository(named, agent.repository) || sameRepository(fullName, agent.repository);
}

export function unreachedWords(failure: CheckoutRefused, repository: string): string {
  return failure.reason === CODER_REFUSAL.NOT_REACHABLE
    ? `your workspace connects no GitHub repository \`${repository}\` it can write to. Name one it connects, as owner/name.`
    : failure.reason;
}

export const PULL_REQUEST_UNAVAILABLE = PULL_REQUEST_REFUSAL.UNAVAILABLE;

const OPENED_AS = {
  DEVELOPER: "developer",
  APP: "app",
} as const;

type OpenedAs = (typeof OPENED_AS)[keyof typeof OPENED_AS];

const OPENER_EVENT = {
  [OPENED_AS.DEVELOPER]: SERVER_PULL_REQUEST_OPENER.DEVELOPER,
  [OPENED_AS.APP]: SERVER_PULL_REQUEST_OPENER.APP,
} as const satisfies Record<OpenedAs, string>;

const OPENED_NEXT = `Once you have checked it, say how with ${AGENT_TOOL.POST_PULL_REQUEST_EVIDENCE}.`;

export type PullRequestToolResult =
  | {
      readonly status: typeof ACTION_RESULT_STATUS.ACCEPTED;
      readonly url: string;
      readonly number: number;
      readonly mention: string;
      readonly openedAs: OpenedAs;
      readonly next: string;
      readonly alreadyOpen?: true;
      readonly note?: string;
    }
  | { readonly status: typeof ACTION_RESULT_STATUS.REJECTED; readonly reason: string };

export function pullRequestRejected(reason: string): PullRequestToolResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

const FALLBACK_NOTE = {
  [AGENT_AUTHOR.APP_UNLINKED]:
    `Opened as ${PRODUCT_NAME}'s GitHub App: the GitHub sign-in of the member who asked for this work was refused. Tell the developer; ` +
    "that member signing in with GitHub again lets a later agent open its pull requests as them.",
  [AGENT_AUTHOR.APP_NO_PUSH]: `Opened as ${PRODUCT_NAME}'s GitHub App: the own GitHub account of the member who asked for this work may not open a pull request on this repository. Tell the developer.`,
} as const satisfies Partial<Record<AgentAuthor, string>>;

type FallbackReason = keyof typeof FALLBACK_NOTE;

const readInput = readEither(openPullRequestInputSchema, { excess: EXCESS_KEYS.DROP });

const OpenedSchema = Schema.Struct({ number: Schema.Int, html_url: Schema.String });

const OpenOfHeadSchema = Schema.Array(
  Schema.Struct({
    number: Schema.Int,
    html_url: Schema.String,
    title: Schema.String,
    body: Schema.NullOr(Schema.String),
    head: Schema.Struct({ ref: Schema.String }),
  }),
);

const UNPROCESSABLE = 422;

const ALREADY_EXISTS = /a pull request already exists/iu;

const ALREADY_OPEN_NOTE =
  "You had already opened this pull request, so this call changed nothing on it: its title, description, and draft state stand as they were.";

const ATTEMPT = {
  OPENED: "opened",
  TOKEN_REFUSED: "token-refused",
  REFUSED: "refused",
} as const;

type Attempt =
  | {
      readonly kind: typeof ATTEMPT.OPENED;
      readonly url: string;
      readonly number: number;
      readonly title: string;
      readonly alreadyOpen?: true;
    }
  | { readonly kind: typeof ATTEMPT.TOKEN_REFUSED; readonly reason: FallbackReason }
  | { readonly kind: typeof ATTEMPT.REFUSED; readonly reason: string };

type Settled = Exclude<Attempt, { readonly kind: typeof ATTEMPT.TOKEN_REFUSED }>;

function closesPullRequestRefusal(reference: ClosingReference): string {
  return (
    `Not opened: the body says "${reference.phrase}", and ${reference.repository ?? ""}#${reference.number} is an open pull request, ` +
    `which GitHub would close when this one merges. Write "${plainReference(reference)}" to refer to it; keep a closing keyword for an issue.`
  );
}

function refusalWords(words: string): string {
  return `Not opened: GitHub said: ${words.slice(0, PULL_REQUEST_BOUNDS.MAX_REFUSAL_CHARS)}`;
}

const openedBefore = /* @__PURE__ */ Effect.fn("web/openedPullRequestBefore")(function* (
  bearer: GitHubBearer,
  fullName: string,
  { head, base }: PullRequestAsked,
  agentId: string,
  refused: { readonly reason: string; readonly alreadyOpen?: true },
): Effect.fn.Return<Attempt> {
  const parts = repositoryParts(fullName);

  const listing = bearer.client.request("GET /repos/{owner}/{repo}/pulls", {
    ...parts,
    head: `${parts.owner}:${head}`,
    base,
    state: "open",
  });

  const listed = yield* githubRead(listing, OpenOfHeadSchema).pipe(
    Effect.tapError((failure) =>
      Effect.logWarning(`A branch's open pull request was not looked up: ${failure._tag}`),
    ),
    Effect.orElseSucceed(() => []),
  );

  const own = listed.find(
    (each) => each.head.ref === head && footerNamesAgent(each.body ?? "", agentId),
  );

  if (own === undefined) return { kind: ATTEMPT.REFUSED, reason: refused.reason };

  return {
    kind: ATTEMPT.OPENED,
    url: own.html_url,
    number: own.number,
    title: own.title,
    ...(refused.alreadyOpen && { alreadyOpen: true }),
  };
});

const attempt = /* @__PURE__ */ Effect.fn("web/openPullRequestAttempt")(function* (
  bearer: GitHubBearer,
  fullName: string,
  pullRequest: PullRequestAsked,
  agentId: string,
): Effect.fn.Return<Attempt> {
  const lookUp = (refused: { readonly reason: string; readonly alreadyOpen?: true }) =>
    openedBefore(bearer, fullName, pullRequest, agentId, refused);

  const unanswered = () => lookUp({ reason: PULL_REQUEST_REFUSAL.UNAVAILABLE });

  const opened = bearer.client.request("POST /repos/{owner}/{repo}/pulls", {
    ...repositoryParts(fullName),
    ...pullRequest,
  });

  return yield* githubRead(opened, OpenedSchema).pipe(
    Effect.map(
      (answer): Attempt => ({
        kind: ATTEMPT.OPENED,
        url: answer.html_url,
        number: answer.number,
        title: pullRequest.title,
      }),
    ),
    Effect.catchTags({
      GitHubUnauthorized: () =>
        Effect.succeed<Attempt>({ kind: ATTEMPT.TOKEN_REFUSED, reason: AGENT_AUTHOR.APP_UNLINKED }),
      GitHubForbidden: () =>
        Effect.succeed<Attempt>({ kind: ATTEMPT.TOKEN_REFUSED, reason: AGENT_AUTHOR.APP_NO_PUSH }),
      GitHubNotFound: () =>
        Effect.succeed<Attempt>({ kind: ATTEMPT.TOKEN_REFUSED, reason: AGENT_AUTHOR.APP_NO_PUSH }),
      GitHubRateLimited: () =>
        Effect.succeed<Attempt>({
          kind: ATTEMPT.REFUSED,
          reason: PULL_REQUEST_REFUSAL.RATE_LIMITED,
        }),
      GitHubRejected: (rejected) => {
        if (rejected.status !== UNPROCESSABLE) {
          return Effect.succeed<Attempt>({
            kind: ATTEMPT.REFUSED,
            reason: PULL_REQUEST_REFUSAL.UNAVAILABLE,
          });
        }

        const reason = refusalWords(rejected.message);

        return ALREADY_EXISTS.test(rejected.message)
          ? lookUp({ reason, alreadyOpen: true })
          : Effect.succeed<Attempt>({ kind: ATTEMPT.REFUSED, reason });
      },
      GitHubUnavailable: unanswered,
      GitHubUnreadable: unanswered,
    }),
  );
});

const attemptAsDeveloper = /* @__PURE__ */ Effect.fn("web/openPullRequestAsDeveloper")(function* (
  target: ConversationTarget,
  agent: Agent,
  { fullName, own }: { readonly fullName: string; readonly own: boolean },
  pullRequest: PullRequestAsked,
): Effect.fn.Return<Attempt | undefined, never, CheckoutServices> {
  const author =
    (own ? agent.author : null) ??
    (yield* readAuthor(agent, fullName).pipe(
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => undefined),
    ));

  if (!own && (author === AGENT_AUTHOR.APP_UNLINKED || author === AGENT_AUTHOR.APP_NO_PUSH)) {
    return { kind: ATTEMPT.TOKEN_REFUSED, reason: author };
  }

  if (author !== AGENT_AUTHOR.DEVELOPER) return undefined;
  const app = yield* GitHubApp;
  const requesters = yield* Effect.option(Effect.tapError(agentRequesters(agent), logStoreFailure));

  if (Option.isNone(requesters)) return undefined;

  return yield* app.userToken(requesters.value.author).pipe(
    Effect.flatMap((bearer) => attempt(bearer, fullName, pullRequest, agent.id)),
    Effect.catchTag("GitHubSignInRequired", () =>
      Effect.succeed<Attempt>({
        kind: ATTEMPT.TOKEN_REFUSED,
        reason: AGENT_AUTHOR.APP_UNLINKED,
      }),
    ),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `The requester's GitHub token for conversation ${target.conversationId} was not read: ${failure._tag}`,
        ),
        { kind: ATTEMPT.REFUSED, reason: PULL_REQUEST_REFUSAL.UNAVAILABLE } satisfies Attempt,
      ),
    ),
  );
});

function pullRequestOf(input: OpenPullRequestInput, footer: string | undefined): PullRequestAsked {
  return {
    head: input.head,
    base: input.base,
    title: input.title,
    body: withFooter(input.body.trimEnd(), footer, PULL_REQUEST_BOUNDS.MAX_BODY_CHARS),
    draft: input.draft,
  };
}

function answerOf(ended: Settled, openedAs: OpenedAs, note?: string): PullRequestToolResult {
  if (ended.kind === ATTEMPT.REFUSED) return pullRequestRejected(ended.reason);
  const notes = [note, ended.alreadyOpen && ALREADY_OPEN_NOTE].filter((each) => each !== undefined);

  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    url: ended.url,
    number: ended.number,
    mention: mentionMarkdownLink(`#${ended.number} ${ended.title}`, ended.url),
    openedAs,
    next: OPENED_NEXT,
    ...(ended.alreadyOpen && { alreadyOpen: true }),
    ...(notes.length === 0 ? undefined : { note: notes.join(" ") }),
  };
}

type OpeningReach = Effect.Success<ReturnType<typeof agentRepositoryToken>> & {
  readonly own: boolean;
};

const attemptOpening = /* @__PURE__ */ Effect.fn("web/attemptPullRequestOpening")(function* (
  target: ConversationTarget,
  agent: Agent,
  input: OpenPullRequestInput,
  { bearer, fullName, access, own }: OpeningReach,
): Effect.fn.Return<PullRequestToolResult, never, CheckoutServices | DatabaseServices | SlackBot> {
  const closed = yield* Effect.result(closedOpenPullRequest(bearer, fullName, input.body));

  if (Result.isFailure(closed)) {
    return pullRequestRejected(
      Predicate.isTagged(closed.failure, "GitHubRateLimited")
        ? PULL_REQUEST_REFUSAL.RATE_LIMITED
        : PULL_REQUEST_REFUSAL.UNAVAILABLE,
    );
  }

  if (closed.success !== undefined) {
    return pullRequestRejected(closesPullRequestRefusal(closed.success));
  }

  const pullRequest = pullRequestOf(input, yield* pullRequestFooter(target.userId, agent));

  if (access.kind === GITHUB_ACCESS.TOKEN) {
    const asMember = yield* attempt(bearer, fullName, pullRequest, agent.id);

    return asMember.kind === ATTEMPT.TOKEN_REFUSED
      ? pullRequestRejected(PULL_REQUEST_REFUSAL.TOKEN_REFUSED)
      : answerOf(asMember, OPENED_AS.DEVELOPER);
  }

  const asDeveloper = yield* attemptAsDeveloper(target, agent, { fullName, own }, pullRequest);

  if (asDeveloper !== undefined && asDeveloper.kind !== ATTEMPT.TOKEN_REFUSED) {
    return answerOf(asDeveloper, OPENED_AS.DEVELOPER);
  }

  const asApp = yield* attempt(bearer, fullName, pullRequest, agent.id);

  if (asApp.kind === ATTEMPT.TOKEN_REFUSED) {
    return pullRequestRejected(PULL_REQUEST_REFUSAL.UNAVAILABLE);
  }

  if (asDeveloper === undefined || asApp.kind === ATTEMPT.REFUSED) {
    return answerOf(asApp, OPENED_AS.APP);
  }

  if (own) {
    yield* recordAgentAuthor(target.userId, agent.id, asDeveloper.reason).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(
          `Why conversation ${target.conversationId}'s pull request was opened as the App was not recorded: ${failure._tag}`,
        ),
      ),
    );
  }

  return answerOf(asApp, OPENED_AS.APP, FALLBACK_NOTE[asDeveloper.reason]);
});

const recordOpened = (
  target: ConversationTarget,
  agent: Agent,
  head: string,
  { fullName, own }: OpeningReach,
) =>
  Effect.gen(function* () {
    if (own) {
      yield* updateAgentBranch(target.userId, agent.id, head);
      yield* agentPublished(target.userId, { ...agent, branch: head, homeBranch: head });

      return;
    }

    yield* recordAgentRepositoryHead(target.userId, agent.id, fullName, head);
    const recorded = yield* readAgent(target.userId, agent.id);

    if (Option.isSome(recorded)) yield* agentPublished(target.userId, recorded.value);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(
        `Conversation ${target.conversationId}'s opened pull request was not recorded on its agent: ${failure._tag}`,
      ),
    ),
  );

export const openPullRequest = /* @__PURE__ */ Effect.fn("web/openPullRequest")(function* (
  target: ConversationTarget,
  agent: Agent,
  input: UnparsedWireValue,
): Effect.fn.Return<PullRequestToolResult, never, CheckoutServices | DatabaseServices | SlackBot> {
  const read = readInput(input);

  if (Result.isFailure(read)) return pullRequestRejected(UNREADABLE_REFUSAL);
  const { repository } = read.success;
  const minted = yield* Effect.result(agentRepositoryToken(target, agent, repository));

  if (Result.isFailure(minted)) {
    return pullRequestRejected(`Not opened: ${unreachedWords(minted.failure, repository)}`);
  }

  const reach = {
    ...minted.success,
    own: ownRepository(agent, repository, minted.success.fullName),
  };

  const result = yield* attemptOpening(target, agent, read.success, reach);

  if (result.status === ACTION_RESULT_STATUS.ACCEPTED) {
    yield* recordOpened(target, agent, read.success.head, reach);

    if (result.alreadyOpen) return result;
    yield* recordServerEvent(
      SERVER_EVENT.PULL_REQUEST_CREATE,
      { userId: target.userId, workspaceId: agent.organizationId },
      {
        opened_as: OPENER_EVENT[result.openedAs],
        is_draft: read.success.draft,
      },
    );
  }

  return result;
});
