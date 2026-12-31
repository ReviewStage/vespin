import {
  AGENT_CALL_FAILURE,
  type AgentPullRequestAnswerView,
  PULL_REQUEST_PART,
  type PullRequestPart,
} from "@repo/features/agent-view";
import type { ConversationPaging } from "@repo/features/agent-wire";
import {
  type AgentPullRequest,
  agentChangesAnswerSchema,
  agentOverviewChecksAnswerSchema,
  agentOverviewConversationAnswerSchema,
  agentOverviewPullRequestAnswerSchema,
  agentPullRequestAnswerSchema,
  agentReviewOptionsAnswerSchema,
  CONVERSATION_PAGE,
  type ListedAgent,
  OVERVIEW_BOUNDS,
} from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  type PullRequestMoved,
  pullRequestMovedOfLive,
  REPOSITORY_PULL_REQUEST_MOVED_READ,
  type RepositoryPullRequestMovedLiveAnswer,
} from "@repo/features/pull-request-moved-live";
import {
  REPOSITORY_PULL_REQUEST_CALL_FAILURE,
  type RepositoryChangesAnswerView,
  type RepositoryConversationOlderAnswer,
  type RepositoryConversationOlderParams,
  type RepositoryOverviewChecksAnswerView,
  type RepositoryOverviewConversationAnswerView,
  type RepositoryOverviewPullRequestAnswerView,
  type RepositoryPullRequestAnswerView,
  type RepositoryPullRequestParams,
  type RepositoryPullRequestPartParams,
  type RepositoryPullRequestViewedAnswerView,
  type RepositoryReviewOptionsAnswerView,
} from "@repo/features/pull-request-view";
import {
  FILE_VIEWED_STATE,
  type FileViewedState,
  PULL_REQUEST_WRITE_OUTCOME,
  pullRequestViewedAnswerSchema,
} from "@repo/features/pull-request-write-wire";
import type { ListedPullRequest } from "@repo/features/task-wire";
import {
  Data,
  Effect,
  Equal,
  FiberMap,
  MutableHashMap,
  MutableHashSet,
  Option,
  type Schema,
  type Scope,
  Stream,
} from "effect";
import { type AppHeldById, type AppRepositoryPullRequestParts, NO_KEYS_HELD } from "./app-state.js";
import { type HeldFetch, heldFetch } from "./held-fetch.js";
import {
  HELD_KEPT_CHARACTERS_EACH,
  type HeldKept,
  type HeldKeptStore,
  keptAsIs,
  keptHeld,
  keptWhile,
  NOT_STORED,
} from "./held-kept.js";
import type { KeptNow } from "./host-acts.js";
import { type ListMove, movesBetween } from "./list-moves.js";
import type { HeldKeyRead } from "./live-collection.js";
import { accountSeal, pushLive } from "./live-push.js";
import {
  conversationJoined,
  conversationJoins,
  conversationOlderLaid,
} from "./pull-request-conversation.js";
import { type PressWrite, pullRequestPresses } from "./pull-request-pressing.js";
import { type Reacting, reactedAlready, reactingLaid } from "./pull-request-reacting.js";
import type { WindowFocus } from "./window-focus.js";

export class RepositoryPullRequestKey extends Data.Class<{
  readonly workspaceId: string;
  readonly repository: string;
  readonly number: number;
}> {}

export interface ListDrawing {
  readonly taskAgents: readonly ListedAgent[];
  readonly agentPullRequests: readonly ListedPullRequest[];
}

export interface PullRequestListing {
  readonly whole: boolean;
  readonly agents: readonly ListMove<ListedAgent>[];
  readonly pullRequests: readonly ListMove<ListedPullRequest>[];
}

export function pullRequestListing(
  before: ListDrawing | undefined,
  after: ListDrawing,
): PullRequestListing {
  const agents = before && movesBetween(before.taskAgents, after.taskAgents);
  const pullRequests = before && movesBetween(before.agentPullRequests, after.agentPullRequests);

  if (agents === undefined || pullRequests === undefined) {
    return {
      whole: true,
      agents: [],
      pullRequests: after.agentPullRequests.map((now) => ({ was: undefined, now })),
    };
  }

  return { whole: false, agents: agents.moves, pullRequests: pullRequests.moves };
}

export interface AgentPullRequestsDependencies {
  readonly gate: () => boolean;
  readonly focus: Pick<WindowFocus, "heard">;
  readonly ask: (agentId: string) => Effect.Effect<AgentPullRequestAnswerView>;
  readonly listings: Effect.Effect<Stream.Stream<PullRequestListing>, never, Scope.Scope>;
  readonly tell: (held: AppHeldById<AgentPullRequestAnswerView>) => void;
  readonly kept?: HeldKept<string, AgentPullRequestAnswerView> | undefined;
  readonly reachesAgent: (agentId: string) => boolean;
}

export interface PullRequestParts<Params> {
  readonly hold: (params: Params) => Effect.Effect<void, never, Scope.Scope>;
  readonly live: (params: Params) => HeldKeyRead;
  readonly retry: (params: Params) => Effect.Effect<void>;
  readonly open: Effect.Effect<void>;
  readonly end: Effect.Effect<void>;
}

export interface RepositoryPullRequestParts
  extends PullRequestParts<RepositoryPullRequestPartParams> {
  readonly now: (params: RepositoryPullRequestPartParams) => KeptNow;
  readonly conversationOlder: (
    params: RepositoryConversationOlderParams,
  ) => Effect.Effect<RepositoryConversationOlderAnswer>;
  readonly viewedMarked: <Answer>(
    params: RepositoryPullRequestParams,
    press: ViewedMark,
    write: PressWrite<ViewedMark, Answer>,
  ) => Effect.Effect<Answer>;
  readonly reacted: <Answer>(
    params: RepositoryPullRequestParams,
    press: Reacting,
    write: PressWrite<Reacting, Answer>,
  ) => Effect.Effect<Answer>;
}

export interface RepositoryPullRequestPartsDependencies {
  readonly gate: () => boolean;
  readonly focus: Pick<WindowFocus, "heard">;
  readonly ask: {
    readonly pullRequest: (
      key: RepositoryPullRequestKey,
    ) => Effect.Effect<RepositoryOverviewPullRequestAnswerView>;
    readonly checks: (
      key: RepositoryPullRequestKey,
    ) => Effect.Effect<RepositoryOverviewChecksAnswerView>;
    readonly conversation: (
      key: RepositoryPullRequestKey,
      paging?: ConversationPaging,
    ) => Effect.Effect<RepositoryOverviewConversationAnswerView>;
    readonly published: (
      key: RepositoryPullRequestKey,
    ) => Effect.Effect<RepositoryPullRequestAnswerView>;
    readonly reviewOptions: (
      key: RepositoryPullRequestKey,
    ) => Effect.Effect<RepositoryReviewOptionsAnswerView>;
    readonly viewed: (
      key: RepositoryPullRequestKey,
    ) => Effect.Effect<RepositoryPullRequestViewedAnswerView>;
    readonly changes: (key: RepositoryPullRequestKey) => Effect.Effect<RepositoryChangesAnswerView>;
  };
  readonly moved: {
    readonly seal: (
      key: RepositoryPullRequestKey,
      poll: boolean,
      userId: string,
      after?: string,
    ) => Effect.Effect<RepositoryPullRequestMovedLiveAnswer | { readonly failure: string }>;
    readonly accountId: () => string | undefined;
  };
  readonly refusals?: PullRequestRefusals | undefined;
  readonly reachesWorkspace: (workspaceId: string) => boolean;
  readonly tell: {
    readonly [Slice in keyof AppRepositoryPullRequestParts]: (
      held: AppRepositoryPullRequestParts[Slice],
    ) => void;
  };
}

const PART_SLICE = {
  [PULL_REQUEST_PART.PULL_REQUEST]: LIVE_READ.REPOSITORY_PULL_REQUEST,
  [PULL_REQUEST_PART.CHECKS]: LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS,
  [PULL_REQUEST_PART.CONVERSATION]: LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION,
  [PULL_REQUEST_PART.PUBLISHED]: LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED,
  [PULL_REQUEST_PART.REVIEW_OPTIONS]: LIVE_READ.REPOSITORY_REVIEW_OPTIONS,
  [PULL_REQUEST_PART.VIEWED]: LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED,
  [PULL_REQUEST_PART.CHANGES]: LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES,
} as const satisfies Record<PullRequestPart, keyof AppRepositoryPullRequestParts>;

type PartFetchOf<Key> = Omit<HeldFetch<Key, unknown>, "answered" | "paged">;

function repositoryPathOf(key: RepositoryPullRequestKey): readonly [string, string, string] {
  return [key.workspaceId, key.repository, String(key.number)];
}

export function repositoryKeyOf(params: RepositoryPullRequestParams): RepositoryPullRequestKey {
  const { workspaceId, repository, number } = params;

  return new RepositoryPullRequestKey({ workspaceId, repository, number });
}

interface MoveAsks {
  readonly moved: boolean;
  readonly checksAlone: boolean;
  readonly pushed: boolean;
}

function movedSince(
  was: PullRequestMoved | null | undefined,
  now: PullRequestMoved | null,
): MoveAsks {
  if (was === undefined || now === null) return { moved: false, checksAlone: false, pushed: false };
  const moved = was === null || now.movedAt !== was.movedAt;
  const pushed = moved && now.headSha !== null && now.headSha !== was?.headSha;

  const checksAlone =
    moved &&
    was !== null &&
    now.overviewMovedAt !== null &&
    now.overviewMovedAt === was.overviewMovedAt &&
    now.headSha === was.headSha;

  return { moved, checksAlone, pushed };
}

function keptOver<Answer extends object>(
  answer: Answer,
  held: Answer | undefined,
): Option.Option<Answer> {
  if (!("failure" in answer)) return Option.some(answer);

  return held !== undefined && !("failure" in held) ? Option.none() : Option.some(answer);
}

const DENIED = [
  REPOSITORY_PULL_REQUEST_CALL_FAILURE.NOT_FOUND,
  REPOSITORY_PULL_REQUEST_CALL_FAILURE.REPOSITORY_NOT_REACHABLE,
] as const;

const REFUSED = { failure: REPOSITORY_PULL_REQUEST_CALL_FAILURE.NOT_FOUND } as const;

export function deniedFailure<Answer extends object>(answer: Answer): string | undefined {
  if (!("failure" in answer)) return undefined;

  return DENIED.find((failure) => failure === answer.failure);
}

function isDenied<Answer extends object>(answer: Answer): boolean {
  return deniedFailure(answer) !== undefined;
}

function deniedOrKeptOver<Answer extends object>(
  answer: Answer,
  held: Answer | undefined,
): Option.Option<Answer> {
  return isDenied(answer) ? Option.some(answer) : keptOver(answer, held);
}

type Check = NonNullable<
  Answered<RepositoryOverviewChecksAnswerView>["pullRequest"]
>["checks"][number];

function checksByKey(checks: readonly Check[]): Map<string | null, Map<string, Check>> | undefined {
  const byApp = new Map<string | null, Map<string, Check>>();

  for (const check of checks) {
    const byName = byApp.get(check.app) ?? new Map<string, Check>();

    if (byName.has(check.name)) return undefined;
    byApp.set(check.app, byName.set(check.name, check));
  }

  return byApp;
}

function checksMergedOver(
  answer: RepositoryOverviewChecksAnswerView,
  held: RepositoryOverviewChecksAnswerView | undefined,
): Option.Option<RepositoryOverviewChecksAnswerView> {
  const laid = deniedOrKeptOver(answer, held);

  if (
    Option.isNone(laid) ||
    "failure" in laid.value ||
    held === undefined ||
    "failure" in held ||
    held.pullRequest === null
  ) {
    return laid;
  }

  const { pullRequest } = laid.value;
  const before = checksByKey(held.pullRequest.checks);

  if (
    pullRequest === null ||
    before === undefined ||
    checksByKey(pullRequest.checks) === undefined
  ) {
    return laid;
  }

  const checks = pullRequest.checks.map((check) => {
    const was = before.get(check.app)?.get(check.name);

    return was !== undefined && JSON.stringify(was) === JSON.stringify(check) ? was : check;
  });

  return Option.some({ ...laid.value, pullRequest: { ...pullRequest, checks } });
}

function withoutCursor<Conversation extends { readonly cursor?: string }>(
  conversation: Conversation,
): Omit<Conversation, "cursor"> {
  const { cursor: _cursor, ...rest } = conversation;

  return rest;
}

const KEPT_PULL_REQUESTS = 20;

const KEPT_ENTRIES_CHARACTERS = HELD_KEPT_CHARACTERS_EACH - 16 * 1024;

type Answered<View> = Exclude<View, { readonly failure: unknown }>;

export const KEPT_PULL_REQUEST_READ = {
  PULL_REQUEST: "pullRequest",
  CHECKS: "pullRequestChecks",
  CONVERSATION: "pullRequestConversation",
  CHAPTERS: "pullRequestChapters",
  CHANGES: "pullRequestChanges",
  PUBLISHED: "pullRequestPublished",
  REVIEW_OPTIONS: "pullRequestReviewOptions",
  VIEWED: "pullRequestViewed",
} as const;

const KEPT_AGENT_PUBLISHED_READ = "agentPullRequestPublished";

const KEPT_AGENT_PUBLISHED = 50;

export function keptKeyOf(key: RepositoryPullRequestKey): string {
  return JSON.stringify([key.workspaceId, key.repository, key.number]);
}

export interface PullRequestRefusals {
  readonly store: HeldKeptStore | undefined;
  readonly refuse: (key: RepositoryPullRequestKey, failure: string) => Effect.Effect<void>;
  readonly refused: (key: RepositoryPullRequestKey) => boolean;
  readonly refusal: (key: RepositoryPullRequestKey) => string | undefined;
  readonly asked: (key: RepositoryPullRequestKey) => void;
  readonly ended: () => void;
  readonly heard: (marked: (key: RepositoryPullRequestKey) => Effect.Effect<void>) => void;
}

export function pullRequestRefusals(store?: HeldKeptStore): PullRequestRefusals {
  const refused = new Map<string, string>();
  const marked: ((key: RepositoryPullRequestKey) => Effect.Effect<void>)[] = [];

  return {
    store:
      store === undefined
        ? undefined
        : {
            loaded: (name) => (refused.has(name.key) ? Effect.undefined : store.loaded(name)),
            kept: (name, json, bound) =>
              refused.has(name.key) ? Effect.void : store.kept(name, json, bound),
            forgotten: store.forgotten,
          },
    refuse: (key, failure) =>
      Effect.suspend(() => {
        const keyOf = keptKeyOf(key);
        const first = !refused.has(keyOf);
        refused.set(keyOf, failure);

        return Effect.andThen(
          store === undefined
            ? Effect.void
            : Effect.forEach(
                Object.values(KEPT_PULL_REQUEST_READ),
                (read) => store.forgotten({ read, key: keyOf }),
                { discard: true },
              ),
          first ? Effect.forEach(marked, (told) => told(key), { discard: true }) : Effect.void,
        );
      }),
    refused: (key) => refused.has(keptKeyOf(key)),
    refusal: (key) => refused.get(keptKeyOf(key)),
    asked: (key) => void refused.delete(keptKeyOf(key)),
    ended: () => refused.clear(),
    heard: (told) => void marked.push(told),
  };
}

function isAnswered<View extends object>(view: View): view is Answered<View> {
  return !("failure" in view);
}

function keptPart<View extends object>(
  store: HeldKeptStore,
  read: string,
  schema: Schema.Codec<Answered<View>, unknown>,
  keptOf: (answer: Answered<View>) => Answered<View> = (answer) => answer,
): HeldKept<RepositoryPullRequestKey, View> {
  const kept = keptHeld(store, {
    read,
    version: 1,
    entries: KEPT_PULL_REQUESTS,
    keyOf: keptKeyOf,
    schema,
    keptOf,
    rowsOf: (answer: Answered<View>) => answer,
  });

  return {
    loaded: kept.loaded,
    keep: (key, rows) => (isAnswered(rows) ? kept.keep(key, rows) : Effect.void),
    forget: kept.forget,
  };
}

function keptConversation<Answer extends typeof agentOverviewConversationAnswerSchema.Type>(
  answer: Answer,
): Answer {
  const { pullRequest } = answer;

  if (pullRequest === null) return answer;
  const { conversation } = pullRequest;
  let room = KEPT_ENTRIES_CHARACTERS;
  let from = conversation.length;
  const floor = Math.max(0, conversation.length - OVERVIEW_BOUNDS.MAX_ENTRIES);

  while (from > floor) {
    const size = JSON.stringify(conversation[from - 1]).length;

    if (size > room) break;
    room -= size;
    from -= 1;
  }

  if (from === 0) return answer;
  const { cursor: _cursor, ...kept } = pullRequest;

  return {
    ...answer,
    pullRequest: {
      ...kept,
      conversation: conversation.slice(from),
      earlier: pullRequest.earlier + from,
    },
  };
}

function keptParts(store: HeldKeptStore) {
  return {
    pullRequest: keptPart<RepositoryOverviewPullRequestAnswerView>(
      store,
      KEPT_PULL_REQUEST_READ.PULL_REQUEST,
      agentOverviewPullRequestAnswerSchema,
    ),
    checks: keptPart<RepositoryOverviewChecksAnswerView>(
      store,
      KEPT_PULL_REQUEST_READ.CHECKS,
      agentOverviewChecksAnswerSchema,
    ),
    conversation: keptPart<RepositoryOverviewConversationAnswerView>(
      store,
      KEPT_PULL_REQUEST_READ.CONVERSATION,
      agentOverviewConversationAnswerSchema,
      keptConversation,
    ),
    changes: keptPart<RepositoryChangesAnswerView>(
      store,
      KEPT_PULL_REQUEST_READ.CHANGES,
      agentChangesAnswerSchema,
    ),
    published: keptPart<RepositoryPullRequestAnswerView>(
      store,
      KEPT_PULL_REQUEST_READ.PUBLISHED,
      agentPullRequestAnswerSchema,
    ),
    reviewOptions: keptPart<RepositoryReviewOptionsAnswerView>(
      store,
      KEPT_PULL_REQUEST_READ.REVIEW_OPTIONS,
      agentReviewOptionsAnswerSchema,
    ),
    viewed: keptPart<RepositoryPullRequestViewedAnswerView>(
      store,
      KEPT_PULL_REQUEST_READ.VIEWED,
      pullRequestViewedAnswerSchema,
    ),
  };
}

export function keptAgentPublished(
  store: HeldKeptStore,
): HeldKept<string, AgentPullRequestAnswerView> {
  const kept = keptAsIs(store, {
    read: KEPT_AGENT_PUBLISHED_READ,
    version: 1,
    entries: KEPT_AGENT_PUBLISHED,
    keyOf: (agentId: string) => agentId,
    schema: agentPullRequestAnswerSchema,
  });

  return {
    loaded: kept.loaded,
    keep: (key, rows) => (isAnswered(rows) ? kept.keep(key, rows) : Effect.void),
    forget: kept.forget,
  };
}

function agentDenied(answer: AgentPullRequestAnswerView): boolean {
  return "failure" in answer && answer.failure === AGENT_CALL_FAILURE.NOT_FOUND;
}

function viewedDenied(answer: RepositoryPullRequestViewedAnswerView): boolean {
  return (
    isDenied(answer) || ("outcome" in answer && answer.outcome !== PULL_REQUEST_WRITE_OUTCOME.DONE)
  );
}

export interface ViewedMark {
  readonly path: string;
  readonly viewed: boolean;
}

function viewedStateIn(
  answer: RepositoryPullRequestViewedAnswerView | undefined,
  { path }: ViewedMark,
): FileViewedState | undefined {
  if (answer === undefined || "failure" in answer) return undefined;

  if (answer.outcome !== PULL_REQUEST_WRITE_OUTCOME.DONE) return undefined;

  return answer.files.find((file) => file.path === path)?.state;
}

function viewedMarkLaid(
  answer: RepositoryPullRequestViewedAnswerView,
  { path }: ViewedMark,
  state: FileViewedState | undefined,
): RepositoryPullRequestViewedAnswerView {
  if ("failure" in answer || answer.outcome !== PULL_REQUEST_WRITE_OUTCOME.DONE) return answer;
  const at = answer.files.findIndex((file) => file.path === path);

  if (state === undefined)
    return { ...answer, files: answer.files.filter((_, each) => each !== at) };

  return {
    ...answer,
    files:
      at < 0
        ? [...answer.files, { path, state }]
        : answer.files.map((file, each) => (each === at ? { ...file, state } : file)),
  };
}

function viewedMergedOver(
  answer: RepositoryPullRequestViewedAnswerView,
  held: RepositoryPullRequestViewedAnswerView | undefined,
): Option.Option<RepositoryPullRequestViewedAnswerView> {
  if (
    held === undefined ||
    "failure" in answer ||
    "failure" in held ||
    answer.outcome !== PULL_REQUEST_WRITE_OUTCOME.DONE ||
    held.outcome !== PULL_REQUEST_WRITE_OUTCOME.DONE
  ) {
    return Option.some(answer);
  }

  const before = new Map(held.files.map((file) => [file.path, file]));

  const files = answer.files.map((file) => {
    const was = before.get(file.path);

    return was !== undefined && was.state === file.state ? was : file;
  });

  return Option.some({ ...answer, files });
}

function changesHeadOf(answer: RepositoryChangesAnswerView | undefined): string | undefined {
  return answer === undefined || "failure" in answer ? undefined : answer.pullRequest?.headSha;
}

function overviewHeadOf(answer: RepositoryOverviewPullRequestAnswerView): string | undefined {
  return "failure" in answer ? undefined : answer.pullRequest?.merging?.headSha;
}

const UNHEARD_FOCUS: Pick<WindowFocus, "heard"> = {
  heard: Effect.succeed(Stream.never),
};

function lineMoved(before: AgentPullRequest, after: AgentPullRequest | undefined): boolean {
  return (
    after === undefined ||
    after.state !== before.state ||
    after.checks !== before.checks ||
    after.queued !== before.queued ||
    after.headSha !== before.headSha
  );
}

type Moved = {
  readonly agents: ReadonlySet<string>;
  readonly opened: ReadonlySet<string>;
  readonly urls: ReadonlySet<string>;
};

function movedIn(listing: PullRequestListing): Moved {
  const agents = new Set<string>();

  for (const { was, now } of listing.agents) {
    if (was !== undefined && now?.status !== was.status) agents.add(was.id);
  }

  const opened = new Set<string>();
  const urls = new Set<string>();

  for (const { was, now } of listing.pullRequests) {
    if (now !== undefined && was?.pullRequest.url !== now.pullRequest.url) opened.add(now.agentId);

    if (was === undefined) continue;
    const line = was.pullRequest;
    const after = now?.pullRequest.url === line.url ? now.pullRequest : undefined;

    if (lineMoved(line, after)) urls.add(line.url);
  }

  return { agents, opened, urls };
}

function agentAddresses(): (
  listing: PullRequestListing,
) => (agentId: string) => string | undefined {
  const agentUrls = new Map<string, string>();

  return (listing) => {
    const wasUrls = new Map(
      listing.pullRequests.map(({ was, now }) => [
        (now ?? was)?.agentId ?? "",
        was?.pullRequest.url,
      ]),
    );

    if (listing.whole) agentUrls.clear();

    for (const { was, now } of listing.pullRequests) {
      if (now !== undefined) agentUrls.set(now.agentId, now.pullRequest.url);
      else if (was !== undefined) agentUrls.delete(was.agentId);
    }

    return (agentId) => (wasUrls.has(agentId) ? wasUrls.get(agentId) : agentUrls.get(agentId));
  };
}

export function agentPullRequests(
  dependencies: AgentPullRequestsDependencies,
): Effect.Effect<PullRequestParts<{ readonly agentId: string }>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { gate, focus, ask, tell } = dependencies;
    const urls = new Map<string, string>();

    const published = yield* heldFetch<typeof LIVE_READ.PULL_REQUEST_PUBLISHED, string>({
      slice: LIVE_READ.PULL_REQUEST_PUBLISHED,
      kept:
        dependencies.kept === undefined
          ? NOT_STORED
          : keptWhile(dependencies.kept, dependencies.reachesAgent),
      denied: agentDenied,
      empty: NO_KEYS_HELD,
      path: (agentId) => [agentId],
      gate,
      focus,
      fetch: (agentId, held) =>
        Effect.map(ask(agentId), (answer) => {
          if (!("failure" in answer) && answer.pullRequest !== null) {
            urls.set(agentId, answer.pullRequest.url);
          }

          return agentDenied(answer) ? Option.some(answer) : keptOver(answer, held);
        }),
      landing: (_agentId, answer, held) =>
        agentDenied(answer) ? answer : Option.getOrUndefined(keptOver(answer, held)),
      tell,
    });

    const addresses = agentAddresses();

    const heard = (listing: PullRequestListing) =>
      Effect.suspend(() => {
        const moved = movedIn(listing);
        const wasUrlOf = addresses(listing);

        if (listing.whole) return Effect.void;

        if (moved.agents.size === 0 && moved.opened.size === 0 && moved.urls.size === 0) {
          return Effect.void;
        }

        const named = (agentId: string) => {
          if (moved.agents.has(agentId) || moved.opened.has(agentId)) return true;
          const url = urls.get(agentId) ?? wasUrlOf(agentId);

          return url !== undefined && moved.urls.has(url);
        };

        return published.wake(named);
      });

    yield* Effect.forkScoped(Stream.runForEach(yield* dependencies.listings, heard));

    return {
      hold: ({ agentId }) => published.hold(agentId),
      live: ({ agentId }) => published.live(agentId),
      retry: ({ agentId }) => published.retry(agentId),
      open: published.open,
      end: published.end,
    };
  });
}

export function repositoryPullRequestParts(
  dependencies: RepositoryPullRequestPartsDependencies,
): Effect.Effect<RepositoryPullRequestParts, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { gate, focus, ask, tell } = dependencies;
    const refusals = dependencies.refusals ?? pullRequestRefusals();
    const kept = refusals.store === undefined ? undefined : keptParts(refusals.store);

    const keptReached = <Rows>(part: HeldKept<RepositoryPullRequestKey, Rows> | undefined) =>
      part === undefined
        ? NOT_STORED
        : keptWhile(part, (key: RepositoryPullRequestKey) =>
            dependencies.reachesWorkspace(key.workspaceId),
          );

    refusals.heard((key) =>
      Effect.forEach(
        Object.values(fetches),
        (fetch) =>
          Effect.andThen(
            Effect.sync(() => fetch.unserve(key)),
            fetch.wake((other) => Equal.equals(other, key)),
          ),
        { discard: true },
      ),
    );

    const askedOver =
      <View extends object>(
        ask: (key: RepositoryPullRequestKey, held: View | undefined) => Effect.Effect<View>,
        over: (answer: View, held: View | undefined) => Option.Option<View> = deniedOrKeptOver,
      ) =>
      (key: RepositoryPullRequestKey, held: View | undefined): Effect.Effect<Option.Option<View>> =>
        Effect.flatMap(ask(key, held), (answer) => {
          const denied = deniedFailure(answer);

          if (denied !== undefined)
            return Effect.as(refusals.refuse(key, denied), Option.some(answer));

          if (refusals.refused(key)) {
            // SAFETY: every part's answer view refuses a pull request out of the reader's reach as `not-found`, one of its own failures.
            return Effect.succeed(Option.some(REFUSED as View));
          }

          return Effect.succeed(over(answer, held));
        });

    const heads = MutableHashMap.empty<RepositoryPullRequestKey, string>();
    const viewedRewritten = MutableHashSet.empty<RepositoryPullRequestKey>();
    const forced = MutableHashSet.empty<RepositoryPullRequestKey>();
    const conversationOwed = MutableHashMap.empty<RepositoryPullRequestKey, number>();
    const conversationRuns = MutableHashMap.empty<RepositoryPullRequestKey, string>();

    const reactions = yield* pullRequestPresses<
      RepositoryOverviewConversationAnswerView,
      Reacting,
      boolean
    >(() => ({
      paged: conversation.paged,
      rowsOf: conversation.rowsOf,
      same: (one, other) => one.subject === other.subject && one.content === other.content,
      stoodIn: (rows, press) => reactedAlready(rows, press, dependencies.moved.accountId()),
      standsAs: ({ mine }) => mine,
      laid: (rows, press, mine) =>
        reactingLaid(rows, { ...press, mine }, dependencies.moved.accountId()),
      repeated: (press, latest) =>
        latest.mine === press.mine ? { ...press, mine: !press.mine } : press,
    }));

    const viewedMarks = yield* pullRequestPresses<
      RepositoryPullRequestViewedAnswerView,
      ViewedMark,
      FileViewedState | undefined
    >(() => ({
      paged: viewed.paged,
      rowsOf: viewed.rowsOf,
      same: (one, other) => one.path === other.path,
      stoodIn: viewedStateIn,
      standsAs: (mark) => (mark.viewed ? FILE_VIEWED_STATE.VIEWED : FILE_VIEWED_STATE.UNVIEWED),
      laid: viewedMarkLaid,
      repeated: (mark, latest) =>
        latest.viewed === mark.viewed ? { ...mark, viewed: !mark.viewed } : mark,
    }));

    let moves = 0;

    const askConversation = (
      key: RepositoryPullRequestKey,
      held: RepositoryOverviewConversationAnswerView | undefined,
    ) =>
      Effect.suspend(() => {
        const due = Option.getOrUndefined(MutableHashMap.get(conversationOwed, key));

        reactions.reading(key);

        const cursor =
          held === undefined || "failure" in held ? undefined : held.pullRequest?.cursor;

        const newest = { page: CONVERSATION_PAGE.NEWEST };

        const asked = Effect.flatMap(ask.conversation(key, { ...newest, cursor }), (answer) =>
          conversationJoins(answer, held) ? Effect.succeed(answer) : ask.conversation(key, newest),
        );

        return Effect.tap(asked, (answer) =>
          Effect.sync(() => {
            const owed = Option.getOrUndefined(MutableHashMap.get(conversationOwed, key));

            if (!("failure" in answer) && owed === due)
              MutableHashMap.remove(conversationOwed, key);
          }),
        );
      });

    const askChanges = (
      key: RepositoryPullRequestKey,
      held: RepositoryChangesAnswerView | undefined,
    ): Effect.Effect<Option.Option<RepositoryChangesAnswerView>> =>
      Effect.suspend(() => {
        const asked = MutableHashSet.has(forced, key);
        MutableHashSet.remove(forced, key);
        const known = Option.getOrUndefined(MutableHashMap.get(heads, key));
        const read = changesHeadOf(held);

        if (!asked && !refusals.refused(key) && read !== undefined && read === known) {
          return Effect.succeed(Option.none());
        }

        return askedOver(ask.changes)(key, held);
      });

    const changes = yield* heldFetch<
      typeof LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES,
      RepositoryPullRequestKey
    >({
      slice: LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES,
      empty: NO_KEYS_HELD,
      path: repositoryPathOf,
      gate,
      focus: UNHEARD_FOCUS,
      fetch: askChanges,
      denied: isDenied,
      kept: kept?.changes ?? NOT_STORED,
      tell: tell[LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES],
    });

    yield* Effect.forkScoped(
      Stream.runForEach(yield* focus.heard, () =>
        changes.wake((key) => {
          const held = changes.rowsOf(key);

          return held === undefined || "failure" in held;
        }),
      ),
    );

    const headHeard = (key: RepositoryPullRequestKey, head: string) =>
      Effect.suspend(() => {
        if (Option.getOrUndefined(MutableHashMap.get(heads, key)) === head) return Effect.void;
        MutableHashMap.set(heads, key, head);
        const held = changes.rowsOf(key);

        return held === undefined || changesHeadOf(held) === head
          ? Effect.void
          : changes.wake((other) => Equal.equals(other, key));
      });

    const pullRequest = yield* heldFetch<
      typeof LIVE_READ.REPOSITORY_PULL_REQUEST,
      RepositoryPullRequestKey
    >({
      slice: LIVE_READ.REPOSITORY_PULL_REQUEST,
      empty: NO_KEYS_HELD,
      path: repositoryPathOf,
      gate,
      focus,
      fetch: (key, held) =>
        Effect.tap(askedOver(ask.pullRequest)(key, held), (answer) => {
          const head = Option.isSome(answer) ? overviewHeadOf(answer.value) : undefined;

          return head === undefined ? Effect.void : headHeard(key, head);
        }),
      denied: isDenied,
      kept: kept?.pullRequest ?? NOT_STORED,
      tell: tell[LIVE_READ.REPOSITORY_PULL_REQUEST],
    });

    const checks = yield* heldFetch<
      typeof LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS,
      RepositoryPullRequestKey
    >({
      slice: LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS,
      empty: NO_KEYS_HELD,
      path: repositoryPathOf,
      gate,
      focus,
      fetch: (key, held) => askedOver(ask.checks, checksMergedOver)(key, held),
      denied: isDenied,
      kept: kept?.checks ?? NOT_STORED,
      tell: tell[LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS],
    });

    const conversation: HeldFetch<
      RepositoryPullRequestKey,
      RepositoryOverviewConversationAnswerView
    > = yield* heldFetch<
      typeof LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION,
      RepositoryPullRequestKey
    >({
      slice: LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION,
      empty: NO_KEYS_HELD,
      path: repositoryPathOf,
      gate,
      focus,
      fetch: askedOver(askConversation),
      landing: (key, answer, held) => {
        if ("failure" in answer) return answer;
        const run = Option.getOrUndefined(MutableHashMap.get(conversationRuns, key));
        const joined = conversationJoined(answer, held, run);

        if (joined !== undefined && answer.pullRequest?.after === undefined) {
          MutableHashMap.remove(conversationRuns, key);
        }

        if (joined === undefined) return undefined;

        return reactions.landed(key, joined);
      },
      denied: isDenied,
      kept: kept?.conversation ?? NOT_STORED,
      tell: tell[LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION],
    });

    const published = yield* heldFetch<
      typeof LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED,
      RepositoryPullRequestKey
    >({
      slice: LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED,
      empty: NO_KEYS_HELD,
      path: repositoryPathOf,
      gate,
      focus,
      fetch: askedOver(ask.published),
      denied: isDenied,
      kept: keptReached(kept?.published),
      tell: tell[LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED],
    });

    const reviewOptions = yield* heldFetch<
      typeof LIVE_READ.REPOSITORY_REVIEW_OPTIONS,
      RepositoryPullRequestKey
    >({
      slice: LIVE_READ.REPOSITORY_REVIEW_OPTIONS,
      empty: NO_KEYS_HELD,
      path: repositoryPathOf,
      gate,
      focus,
      fetch: askedOver(ask.reviewOptions),
      denied: isDenied,
      kept: keptReached(kept?.reviewOptions),
      tell: tell[LIVE_READ.REPOSITORY_REVIEW_OPTIONS],
    });

    const viewed: HeldFetch<RepositoryPullRequestKey, RepositoryPullRequestViewedAnswerView> =
      yield* heldFetch<typeof LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED, RepositoryPullRequestKey>({
        slice: LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED,
        empty: NO_KEYS_HELD,
        path: repositoryPathOf,
        gate,
        focus,
        fetch: (key, held) =>
          Effect.suspend(() => {
            const rewritten = MutableHashSet.has(viewedRewritten, key);
            MutableHashSet.remove(viewedRewritten, key);
            viewedMarks.reading(key);

            const over = rewritten
              ? (
                  answer: RepositoryPullRequestViewedAnswerView,
                  was: RepositoryPullRequestViewedAnswerView | undefined,
                ) =>
                  "failure" in answer
                    ? deniedOrKeptOver(answer, was)
                    : viewedMergedOver(answer, was)
              : viewedMergedOver;

            return askedOver(ask.viewed, over)(key, held);
          }),
        landing: (key, answer) => viewedMarks.landed(key, answer),
        denied: viewedDenied,
        kept: keptReached(kept?.viewed),
        tell: tell[LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED],
      });

    const fetches: Readonly<Record<PullRequestPart, PartFetchOf<RepositoryPullRequestKey>>> = {
      [PULL_REQUEST_PART.PULL_REQUEST]: pullRequest,
      [PULL_REQUEST_PART.CHECKS]: checks,
      [PULL_REQUEST_PART.CONVERSATION]: conversation,
      [PULL_REQUEST_PART.PUBLISHED]: published,
      [PULL_REQUEST_PART.REVIEW_OPTIONS]: reviewOptions,
      [PULL_REQUEST_PART.VIEWED]: viewed,
      [PULL_REQUEST_PART.CHANGES]: changes,
    };

    const every = Object.values(fetches);

    const moving: readonly PartFetchOf<RepositoryPullRequestKey>[] = [
      pullRequest,
      checks,
      conversation,
      published,
    ];

    const checksMoving: readonly PartFetchOf<RepositoryPullRequestKey>[] = [
      pullRequest,
      checks,
      published,
    ];

    const follows = yield* FiberMap.make<RepositoryPullRequestKey>();

    const holders = MutableHashMap.empty<RepositoryPullRequestKey, number>();

    const holdersOf = (key: RepositoryPullRequestKey) =>
      Option.getOrElse(MutableHashMap.get(holders, key), () => 0);

    const followMoved = (key: RepositoryPullRequestKey): Effect.Effect<void> => {
      const named = (other: RepositoryPullRequestKey) => Equal.equals(other, key);
      let last: PullRequestMoved | null | undefined;

      const seal = accountSeal(
        { accountId: dependencies.moved.accountId, gate },
        (userId, poll, after) =>
          Effect.tap(dependencies.moved.seal(key, poll, userId, after), (sealed) =>
            "failure" in sealed && isDenied(sealed)
              ? refusals.refuse(key, sealed.failure)
              : Effect.void,
          ),
      );

      return pushLive({
        seal,
        rows: REPOSITORY_PULL_REQUEST_MOVED_READ.rows,
        decode: (parts) => pullRequestMovedOfLive(parts.moved),
        publish: (now) =>
          Effect.suspend(() => {
            if (now === undefined) return Effect.void;
            const { moved, checksAlone, pushed } = movedSince(last, now);
            last = now;
            const owed = MutableHashMap.has(conversationOwed, key);

            const asking = checksAlone && !owed ? checksMoving : moving;

            const heard =
              now === null || now.headSha === null ? Effect.void : headHeard(key, now.headSha);

            if (!moved) return heard;

            if (asking === moving) {
              moves += 1;
              MutableHashMap.set(conversationOwed, key, moves);
            }

            return Effect.andThen(
              Effect.forEach(asking, (fetch) => fetch.wake(named), { discard: true }),
              Effect.andThen(pushed ? viewed.wake(named) : Effect.void, heard),
            );
          }),
      });
    };

    const holdMoved = (key: RepositoryPullRequestKey) =>
      Effect.gen(function* () {
        MutableHashMap.set(holders, key, holdersOf(key) + 1);
        yield* FiberMap.run(follows, key, followMoved(key), { onlyIfMissing: true });
        yield* Effect.addFinalizer(() =>
          Effect.suspend(() => {
            const left = holdersOf(key) - 1;

            if (left > 0) {
              MutableHashMap.set(holders, key, left);

              return Effect.void;
            }

            MutableHashMap.remove(holders, key);
            MutableHashMap.remove(conversationOwed, key);

            return FiberMap.remove(follows, key);
          }),
        );
      });

    const reopen = Effect.suspend(() =>
      Effect.forEach(
        [...MutableHashMap.keys(holders)],
        (key) => FiberMap.run(follows, key, followMoved(key)),
        { discard: true },
      ),
    );

    const conversationOlder = ({
      before,
      ...params
    }: RepositoryConversationOlderParams): Effect.Effect<RepositoryConversationOlderAnswer> =>
      Effect.suspend(() => {
        const key = repositoryKeyOf(params);

        return Effect.flatMap(
          ask.conversation(key, { page: CONVERSATION_PAGE.OLDER, cursor: before }),
          (answer): Effect.Effect<RepositoryConversationOlderAnswer> => {
            const denied = deniedFailure(answer);

            if (denied !== undefined) return Effect.as(refusals.refuse(key, denied), REFUSED);

            if (refusals.refused(key)) return Effect.succeed(REFUSED);

            if ("failure" in answer) return Effect.succeed({ failure: answer.failure });
            const read = answer.pullRequest;

            if (read !== null && read.conversation.length === 0) {
              const held = conversation.rowsOf(key);
              const stood = held === undefined || "failure" in held ? null : held.pullRequest;

              if (
                stood === null ||
                stood.conversation[0]?.id !== before ||
                stood.earlier === read.earlier
              ) {
                return Effect.succeed({ landed: false });
              }

              conversation.paged(key, (now) =>
                now === undefined || "failure" in now || now.pullRequest === null
                  ? undefined
                  : { ...now, pullRequest: withoutCursor(now.pullRequest) },
              );

              return Effect.as(
                conversation.wake((other) => Equal.equals(other, key)),
                { landed: false },
              );
            }

            const landed = conversation.paged(key, (held) =>
              conversationOlderLaid(held, before, answer),
            );

            if (landed && !MutableHashMap.has(conversationRuns, key)) {
              MutableHashMap.set(conversationRuns, key, before);
            }

            return Effect.succeed({ landed });
          },
        );
      });

    return {
      reacted: (params, press, write) => reactions.press(repositoryKeyOf(params), press, write),
      conversationOlder,
      viewedMarked: (params, press, write) =>
        Effect.suspend(() => {
          const key = repositoryKeyOf(params);

          return Effect.tap(viewedMarks.press(key, press, write), (answer) => {
            if (!write.took(answer)) return Effect.void;
            MutableHashSet.add(viewedRewritten, key);

            return viewed.retry(key);
          });
        }),
      hold: (params) =>
        Effect.andThen(
          holdMoved(repositoryKeyOf(params)),
          fetches[params.part].hold(repositoryKeyOf(params)),
        ),
      live: (params) => fetches[params.part].live(repositoryKeyOf(params)),
      now: (params) => ({
        ...fetches[params.part].now(repositoryKeyOf(params)),
        slice: PART_SLICE[params.part],
      }),
      retry: (params) =>
        Effect.suspend(() => {
          const key = repositoryKeyOf(params);
          refusals.asked(key);

          if (params.part === PULL_REQUEST_PART.CHANGES) MutableHashSet.add(forced, key);

          return fetches[params.part].retry(key);
        }),
      open: Effect.andThen(
        Effect.forEach(every, (fetch) => fetch.open, { discard: true }),
        reopen,
      ),
      end: Effect.andThen(
        Effect.sync(() => {
          refusals.ended();
          MutableHashMap.clear(heads);
          MutableHashSet.clear(forced);
          MutableHashSet.clear(viewedRewritten);
          MutableHashMap.clear(conversationOwed);
          MutableHashMap.clear(conversationRuns);
          reactions.clear();
          viewedMarks.clear();
        }),
        Effect.andThen(
          FiberMap.clear(follows),
          Effect.forEach(every, (fetch) => fetch.end, { discard: true }),
        ),
      ),
    };
  });
}
