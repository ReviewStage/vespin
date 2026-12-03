import type { DatabaseServices } from "@repo/database/core/query";
import {
  type AgentRepositoryEntry,
  readAgentRepositories,
  recordAgentRepositoryHead,
} from "@repo/database/models/agent-repositories";
import {
  type Agent,
  recordAgentAuthor,
  updateAgentBranch,
  type WithRepository,
} from "@repo/database/models/agent-store";
import { turnAsker } from "@repo/database/models/turn-asker";
import { readAccountNames } from "@repo/database/models/workspace-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_AUTHOR, AGENT_KIND, type AgentAuthor } from "@repo/features/agent-wire";
import {
  GITHUB_ACCESS,
  githubRepositoryFullNameSchema,
} from "@repo/features/github-repositories-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  ACTION_RESULT_STATUS,
  EXCESS_KEYS,
  repositoryParts,
  type UnparsedWireValue,
} from "@repo/wire";
import { describeWire, readEither } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import {
  recordServerEvent,
  SERVER_EVENT,
  SERVER_PULL_REQUEST_OPENER,
} from "../../events/server-events.js";
import { GitHubApp, type GitHubBearer, githubRead } from "../../github/github-app.js";
import { logStoreFailure, logStoreFailureAmong } from "../../http/store-failure.js";
import { agentRepositoryToken, type CheckoutServices } from "./checkout.js";
import { agentPublished } from "./published.js";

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
    "The repository to open it in, as owner/name: your own, which your own values in your instructions name, or another you work in beside it.",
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

export const OPEN_PULL_REQUEST_TOOL = {
  name: AGENT_TOOL.OPEN_PULL_REQUEST,
  description:
    "Open the pull request for a branch you pushed: head is the branch, body its description in Markdown, and base the branch it " +
    "merges into: the branch your own values name, else the repository's default branch, or the parent's branch for a stacked pull request; " +
    "draft false opens it ready for review, true as a draft. " +
    `Use this rather than \`gh pr create\`: it opens as the developer who started you where you write as them, and as ${PRODUCT_NAME}'s GitHub ` +
    "App otherwise, and adds nothing to the description. Where GitHub refuses the developer's own access, it opens as the App " +
    "and the answer says so, and your later pull requests open as the App too; tell the developer, who can sign in with GitHub again.",
  inputSchema: openPullRequestInputSchema,
} as const;

const PULL_REQUEST_REFUSAL = {
  UNAVAILABLE: "Not opened: GitHub could not be reached. The call may be made again.",
  RATE_LIMITED:
    "Not opened: GitHub is limiting how fast requests may come. Make the call again in a minute.",
  TOKEN_REFUSED:
    "Not opened: GitHub refused the developer's own GitHub token on this repository. Tell them.",
} as const;

export function listedRepositories(repositories: readonly AgentRepositoryEntry[]): string {
  return repositories.map((each) => `\`${each.repository}\``).join(", ");
}

function unreadableRefusal(repositories: readonly AgentRepositoryEntry[]): string {
  return (
    `Not opened: the call needs head, title, body, repository, base, and draft, the title at most ${PULL_REQUEST_BOUNDS.MAX_TITLE_CHARS} characters, ` +
    `repository one you work in: ${listedRepositories(repositories)}, and base the branch it merges into: ` +
    "the branch your own values name, else the repository's default branch, or the parent's branch for a stacked pull request, " +
    "and draft false to open it ready for review or true to open it as a draft."
  );
}

function repositoryRefusal(repositories: readonly AgentRepositoryEntry[]): string {
  return `Not opened: name the repository to open it in as repository, one you work in: ${listedRepositories(repositories)}.`;
}

export const PULL_REQUEST_UNAVAILABLE = PULL_REQUEST_REFUSAL.UNAVAILABLE;

const OPENED_AS = {
  DEVELOPER: "developer",
  ASKER: "asker",
  APP: "app",
} as const;

type OpenedAs = (typeof OPENED_AS)[keyof typeof OPENED_AS];

const OPENER_EVENT = {
  [OPENED_AS.DEVELOPER]: SERVER_PULL_REQUEST_OPENER.DEVELOPER,
  [OPENED_AS.ASKER]: SERVER_PULL_REQUEST_OPENER.ASKER,
  [OPENED_AS.APP]: SERVER_PULL_REQUEST_OPENER.APP,
} as const satisfies Record<OpenedAs, string>;

const OPENED_NEXT = `Once you have checked it, say how with ${AGENT_TOOL.POST_PULL_REQUEST_EVIDENCE}.`;

export type PullRequestToolResult =
  | {
      readonly status: typeof ACTION_RESULT_STATUS.ACCEPTED;
      readonly url: string;
      readonly number: number;
      readonly openedAs: OpenedAs;
      readonly next: string;
      readonly note?: string;
    }
  | { readonly status: typeof ACTION_RESULT_STATUS.REJECTED; readonly reason: string };

export function pullRequestRejected(reason: string): PullRequestToolResult {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

const FALLBACK_NOTE = {
  [AGENT_AUTHOR.APP_UNLINKED]:
    `Opened as ${PRODUCT_NAME}'s GitHub App: the developer's GitHub sign-in was refused. Tell them; signing in with GitHub again ` +
    "lets a later agent open its pull requests as them.",
  [AGENT_AUTHOR.APP_NO_PUSH]: `Opened as ${PRODUCT_NAME}'s GitHub App: the developer's own GitHub account may not open a pull request on this repository. Tell them.`,
} as const satisfies Partial<Record<AgentAuthor, string>>;

type FallbackReason = keyof typeof FALLBACK_NOTE;

const readInput = readEither(openPullRequestInputSchema, { excess: EXCESS_KEYS.DROP });

const OpenedSchema = Schema.Struct({ number: Schema.Int, html_url: Schema.String });

const UNPROCESSABLE = 422;

const ATTEMPT = {
  OPENED: "opened",
  TOKEN_REFUSED: "token-refused",
  REFUSED: "refused",
} as const;

type Attempt =
  | { readonly kind: typeof ATTEMPT.OPENED; readonly url: string; readonly number: number }
  | { readonly kind: typeof ATTEMPT.TOKEN_REFUSED; readonly reason: FallbackReason }
  | { readonly kind: typeof ATTEMPT.REFUSED; readonly reason: string };

type Settled = Exclude<Attempt, { readonly kind: typeof ATTEMPT.TOKEN_REFUSED }>;

function refusalWords(words: string): string {
  return `Not opened: GitHub said: ${words.slice(0, PULL_REQUEST_BOUNDS.MAX_REFUSAL_CHARS)}`;
}

const attempt = /* @__PURE__ */ Effect.fn("web/openPullRequestAttempt")(function* (
  bearer: GitHubBearer,
  fullName: string,
  pullRequest: PullRequestAsked,
): Effect.fn.Return<Attempt> {
  const opened = bearer.client.request("POST /repos/{owner}/{repo}/pulls", {
    ...repositoryParts(fullName),
    ...pullRequest,
  });

  return yield* githubRead(opened, OpenedSchema).pipe(
    Effect.map(
      (answer): Attempt => ({ kind: ATTEMPT.OPENED, url: answer.html_url, number: answer.number }),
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
      GitHubRejected: (rejected) =>
        Effect.succeed<Attempt>({
          kind: ATTEMPT.REFUSED,
          reason:
            rejected.status === UNPROCESSABLE
              ? refusalWords(rejected.message)
              : PULL_REQUEST_REFUSAL.UNAVAILABLE,
        }),
    }),
    Effect.orElseSucceed(
      (): Attempt => ({ kind: ATTEMPT.REFUSED, reason: PULL_REQUEST_REFUSAL.UNAVAILABLE }),
    ),
  );
});

const attemptAsMember = /* @__PURE__ */ Effect.fn("web/openPullRequestAsMember")(function* (
  target: ConversationTarget,
  userId: string,
  fullName: string,
  pullRequest: PullRequestAsked,
): Effect.fn.Return<Attempt, never, CheckoutServices> {
  const app = yield* GitHubApp;

  return yield* app.userToken(userId).pipe(
    Effect.flatMap((bearer) => attempt(bearer, fullName, pullRequest)),
    Effect.catchTag("GitHubSignInRequired", () =>
      Effect.succeed<Attempt>({
        kind: ATTEMPT.TOKEN_REFUSED,
        reason: AGENT_AUTHOR.APP_UNLINKED,
      }),
    ),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `A member's GitHub token for conversation ${target.conversationId} was not read: ${failure._tag}`,
        ),
        { kind: ATTEMPT.REFUSED, reason: PULL_REQUEST_REFUSAL.UNAVAILABLE } satisfies Attempt,
      ),
    ),
  );
});

const attemptAsDeveloper = /* @__PURE__ */ Effect.fn("web/openPullRequestAsDeveloper")(function* (
  target: ConversationTarget,
  agent: Agent,
  fullName: string,
  pullRequest: PullRequestAsked,
): Effect.fn.Return<Attempt | undefined, never, CheckoutServices> {
  if (agent.author !== AGENT_AUTHOR.DEVELOPER) return undefined;

  return yield* attemptAsMember(target, target.userId, fullName, pullRequest);
});

interface OpenedForMember {
  readonly userId: string;
  readonly name: string;
}

function withRequestedBy(pullRequest: PullRequestAsked, member: OpenedForMember): PullRequestAsked {
  const line = `Requested by ${member.name}.`;
  const body = pullRequest.body === "" ? line : `${pullRequest.body}\n\n${line}`;

  return { ...pullRequest, body };
}

function memberFallbackNote(member: OpenedForMember): string {
  return (
    `Opened as ${PRODUCT_NAME}'s GitHub App, the description ending on "Requested by ${member.name}.": ` +
    `their GitHub sign-in was refused or may not open a pull request on this repository. Tell them; signing in with GitHub again lets a later pull request open as them.`
  );
}

const attemptForMember = /* @__PURE__ */ Effect.fn("web/openPullRequestForMember")(function* (
  target: ConversationTarget,
  member: OpenedForMember,
  app: GitHubBearer,
  fullName: string,
  pullRequest: PullRequestAsked,
): Effect.fn.Return<PullRequestToolResult, never, CheckoutServices> {
  const asMember = yield* attemptAsMember(target, member.userId, fullName, pullRequest);

  if (asMember.kind !== ATTEMPT.TOKEN_REFUSED) return answerOf(asMember, OPENED_AS.ASKER);
  const asApp = yield* attempt(app, fullName, withRequestedBy(pullRequest, member));

  if (asApp.kind === ATTEMPT.TOKEN_REFUSED) {
    return pullRequestRejected(PULL_REQUEST_REFUSAL.UNAVAILABLE);
  }

  return answerOf(asApp, OPENED_AS.APP, memberFallbackNote(member));
});

const openedFor = /* @__PURE__ */ Effect.fn("web/pullRequestOpenedFor")(function* (
  target: ConversationTarget,
  agent: Agent,
) {
  if (agent.kind !== AGENT_KIND.MANAGER) return Option.none<OpenedForMember>();
  const asker = yield* turnAsker(target);

  if (asker === target.userId) return Option.none<OpenedForMember>();
  const name = yield* Effect.fromNullishOr((yield* readAccountNames([asker])).get(asker));

  return Option.some<OpenedForMember>({ userId: asker, name });
});

function pullRequestOf(input: OpenPullRequestInput): PullRequestAsked {
  return {
    head: input.head,
    base: input.base,
    title: input.title,
    body: input.body.trimEnd(),
    draft: input.draft,
  };
}

function answerOf(ended: Settled, openedAs: OpenedAs, note?: string): PullRequestToolResult {
  if (ended.kind === ATTEMPT.REFUSED) return pullRequestRejected(ended.reason);

  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    url: ended.url,
    number: ended.number,
    openedAs,
    next: OPENED_NEXT,
    ...(note === undefined ? undefined : { note }),
  };
}

const attemptOpening = /* @__PURE__ */ Effect.fn("web/attemptPullRequestOpening")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  input: OpenPullRequestInput,
  extra: AgentRepositoryEntry | undefined,
): Effect.fn.Return<PullRequestToolResult, never, CheckoutServices | DatabaseServices> {
  const minted = yield* Effect.result(agentRepositoryToken(target, agent, extra?.repository));

  if (Result.isFailure(minted)) return pullRequestRejected(`Not opened: ${minted.failure.reason}`);
  const { bearer, fullName, access } = minted.success;
  const pullRequest = pullRequestOf(input);

  if (access.kind === GITHUB_ACCESS.TOKEN) {
    const asMember = yield* attempt(bearer, fullName, pullRequest);

    return asMember.kind === ATTEMPT.TOKEN_REFUSED
      ? pullRequestRejected(PULL_REQUEST_REFUSAL.TOKEN_REFUSED)
      : answerOf(asMember, OPENED_AS.DEVELOPER);
  }

  const forMember = yield* Effect.result(
    Effect.tapError(openedFor(target, agent), logStoreFailureAmong),
  );

  if (Result.isFailure(forMember)) return pullRequestRejected(PULL_REQUEST_REFUSAL.UNAVAILABLE);

  if (Option.isSome(forMember.success)) {
    return yield* attemptForMember(target, forMember.success.value, bearer, fullName, pullRequest);
  }

  const asDeveloper = yield* attemptAsDeveloper(target, agent, fullName, pullRequest);

  if (asDeveloper !== undefined && asDeveloper.kind !== ATTEMPT.TOKEN_REFUSED) {
    return answerOf(asDeveloper, OPENED_AS.DEVELOPER);
  }

  const asApp = yield* attempt(bearer, fullName, pullRequest);

  if (asApp.kind === ATTEMPT.TOKEN_REFUSED) {
    return pullRequestRejected(PULL_REQUEST_REFUSAL.UNAVAILABLE);
  }

  if (asDeveloper === undefined || asApp.kind === ATTEMPT.REFUSED) {
    return answerOf(asApp, OPENED_AS.APP);
  }

  yield* recordAgentAuthor(target.userId, agent.id, asDeveloper.reason).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(
        `Why conversation ${target.conversationId}'s pull request was opened as the App was not recorded: ${failure._tag}`,
      ),
    ),
  );

  return answerOf(asApp, OPENED_AS.APP, FALLBACK_NOTE[asDeveloper.reason]);
});

const recordOpened = (
  target: ConversationTarget,
  agent: Agent,
  head: string,
  extra: AgentRepositoryEntry | undefined,
) =>
  Effect.gen(function* () {
    if (extra === undefined) {
      yield* updateAgentBranch(target.userId, agent.id, head);
      yield* agentPublished(target.userId, { ...agent, branch: head });

      return;
    }

    yield* recordAgentRepositoryHead(target.userId, agent.id, extra.repository, head);
    yield* agentPublished(target.userId, agent);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(
        `Conversation ${target.conversationId}'s opened pull request was not recorded on its agent: ${failure._tag}`,
      ),
    ),
  );

export function chosenExtra(
  named: string,
  repositories: readonly AgentRepositoryEntry[],
): Result.Result<AgentRepositoryEntry | undefined, string> {
  const [own, ...extras] = repositories;
  const lowered = named.toLowerCase();

  if (own === undefined || own.repository.toLowerCase() === lowered)
    return Result.succeed(undefined);
  const extra = extras.find((each) => each.repository.toLowerCase() === lowered);

  return extra === undefined ? Result.fail(repositoryRefusal(repositories)) : Result.succeed(extra);
}

export const openPullRequest = /* @__PURE__ */ Effect.fn("web/openPullRequest")(function* (
  target: ConversationTarget,
  agent: WithRepository<Agent>,
  input: UnparsedWireValue,
): Effect.fn.Return<PullRequestToolResult, never, CheckoutServices | DatabaseServices> {
  const repositories = yield* Effect.result(
    Effect.tapError(readAgentRepositories(target.userId, agent.id), logStoreFailure),
  );

  if (Result.isFailure(repositories)) return pullRequestRejected(PULL_REQUEST_REFUSAL.UNAVAILABLE);
  const read = readInput(input);

  if (Result.isFailure(read)) return pullRequestRejected(unreadableRefusal(repositories.success));
  const chosen = chosenExtra(read.success.repository, repositories.success);

  if (Result.isFailure(chosen)) return pullRequestRejected(chosen.failure);
  const extra = chosen.success;
  const result = yield* attemptOpening(target, agent, read.success, extra);

  if (result.status === ACTION_RESULT_STATUS.ACCEPTED) {
    yield* recordOpened(target, agent, read.success.head, extra);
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
