/**
 * pull-request-parts.ts -- the pull requests the windows hold: each agent's own as its card draws it, and the parts of each pull request a Pull request tab names by its repository and number, fetched while held and asked again as they move.
 *
 * What an agent published, its branch and the pull request from it as the
 * service last read it from GitHub, is held by the agent alone for the
 * card that draws it (`agentPullRequests`). It is a fetch the host holds
 * (`heldFetch`), asked as a window first holds it, as a window comes
 * forward, and on its own Try again, and asked again as the agent's status
 * moves, which is how its end is heard, as the task list first names a
 * pull request the agent published, or another in its place, or as the
 * list's line for it moves: its state, checks, merge queue, or head commit,
 * which a push moves. Note that the line is found by the pull request's
 * address, from the published read's own answer, or from the agent's listed
 * pull request before it answers. An ask that fails after one answered keeps
 * that answer, as a fetch the host holds does; one that fails before any
 * answered holds the failure, so its card says why.
 *
 * A Pull request tab that names its pull request by its repository and
 * number, with no agent, holds the same parts, and its changed files, by the workspace whose
 * installation reaches the repository, the repository, and the number
 * (`repositoryPullRequestParts`). Nothing of it is tied to an agent: while
 * a window holds any of its parts, the host follows when GitHub last said
 * the pull request moved (`REPOSITORY_PULL_REQUEST_MOVED_READ`), which every
 * delivery about it, its reviews, its comments, its review threads, or its
 * checks moves, whoever opened it. Its first four parts are asked again
 * together as that moves, but under Instant surfaces, where the follow says
 * its checks alone moved since it was last heard (`overviewMovedAt` stood
 * still at the same head), all but its conversation, since the pull request
 * and the published line carry the checks' summary and the merge state they
 * move, unless a move before it asked the conversation and no read of it
 * has answered since, and its checks are merged by their app and name over
 * those held;
 * its viewed marks and changed files as the head
 * GitHub names moves too, the changed files on focus only while they hold
 * no answer, since a diff may be large; and its pickers' options on focus
 * and Try again alone. A follow the
 * service refused for good, a workspace the reader is no member of, stops,
 * and its parts are asked again on focus and Try again alone. The pull
 * request, its checks, its conversation, and its changed files (read under
 * Instant surfaces alone) keep their last answer on the
 * account's disk across a launch (`keptParts`, `held-kept.ts`), so a tab
 * opened after one draws them at once while they are asked again; under
 * Instant surfaces in its workspace, so do its published line, its pickers'
 * options, and its viewed marks, each mark that did not move standing as
 * held as a live answer lands, and an agent's published pull request, by
 * the workspace of its task.
 */

import type { ConversationPaging } from "@repo/features";
import {
  AGENT_CALL_FAILURE,
  type AgentPullRequestAnswerView,
  PULL_REQUEST_PART,
  type PullRequestPart,
} from "@repo/features/agent-view";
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
import { LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  type PullRequestMoved,
  pullRequestMovedOfLive,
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
  gatedKept,
  HELD_KEPT_CHARACTERS_EACH,
  type HeldKept,
  type HeldKeptStore,
  keptHeld,
  NOT_STORED,
  turningOf,
} from "./held-kept.js";
import { type ListMove, movesBetween } from "./list-moves.js";
import { pushedFailure, pushLive } from "./live-push.js";
import {
  conversationJoined,
  conversationJoins,
  conversationOlderLaid,
} from "./pull-request-conversation.js";
import type { WindowFocus } from "./window-focus.js";

/** Whose part: one pull request named by its repository and number, by the workspace whose installation reaches the repository, the repository's full name, and the number. */
export class RepositoryPullRequestKey extends Data.Class<{
  readonly workspaceId: string;
  readonly repository: string;
  readonly number: number;
}> {}

/** The task list's agents and their pull requests as one drawing of it holds them. */
export interface ListDrawing {
  readonly taskAgents: readonly ListedAgent[];
  readonly agentPullRequests: readonly ListedPullRequest[];
}

/**
 * One drawing of the task list as the parts read it: the agents and the
 * pull requests that moved since the drawing before, each as it stood and
 * as it stands, told by the list's live queries (`list-moves.ts`), or every
 * pull request as come where the drawing starts the list anew.
 */
export interface PullRequestListing {
  /** Whether the drawing starts the list anew, the first of a session or one no drawing before it can be told the moves since, so nothing in it moved. */
  readonly whole: boolean;
  readonly agents: readonly ListMove<ListedAgent>[];
  readonly pullRequests: readonly ListMove<ListedPullRequest>[];
}

/** The listing of the drawing `after`, told the moves since `before`; whole where there is no drawing before it or the moves since it cannot be told. */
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
  /** Whether the account gate stands open, so a read may be asked. */
  readonly gate: () => boolean;
  readonly focus: WindowFocus;
  /** One ask of what `agentId` published: what the service answered, or why there is none. */
  readonly ask: (agentId: string) => Effect.Effect<AgentPullRequestAnswerView>;
  /** The task list each time it is drawn, from the caller's listening on. */
  readonly listings: Effect.Effect<Stream.Stream<PullRequestListing>, never, Scope.Scope>;
  /** How the slice is told, whole, each time any agent's read moves. */
  readonly tell: (held: AppHeldById<AgentPullRequestAnswerView>) => void;
  /** What each agent's read keeps across a launch (`keptAgentPublished`), only where `instantOf` says so; none keeps nothing. */
  readonly kept?: HeldKept<string, AgentPullRequestAnswerView> | undefined;
  /** Whether Instant surfaces is on in the workspace of `agentId`'s task, which its read is kept behind, and under which a refusal of the agent takes the place of what it held; off where none is handed. */
  readonly instantOf?: ((agentId: string) => boolean) | undefined;
}

/** The reads the windows hold, by what names them, and what the host does for them. */
export interface PullRequestParts<Params> {
  /** Holds one part for the caller's scope, asking it where no window held it; let go with the last scope holding it, it is kept a while among those let go lately. */
  readonly hold: (params: Params) => Effect.Effect<void, never, Scope.Scope>;
  /** Asks one held part again at once, as Try again asks; answers once that ask has landed. */
  readonly retry: (params: Params) => Effect.Effect<void>;
  /** Follows every held part anew, as the account gate opening asks. */
  readonly open: Effect.Effect<void>;
  /** Lets every part go and tells none held: the session ended. */
  readonly end: Effect.Effect<void>;
}

/** The parts of the pull requests the windows hold by their repository and number, and the older pages of their conversations a reader scrolls to. */
export interface RepositoryPullRequestParts
  extends PullRequestParts<RepositoryPullRequestPartParams> {
  /**
   * Reads the page of a pull request's conversation older than the entry
   * `before` names, under Instant surfaces in its workspace, and lays it
   * below the entries held; `landed` false where nothing was laid, as where
   * they no longer begin at `before`, or the experiment is off.
   */
  readonly conversationOlder: (
    params: RepositoryConversationOlderParams,
  ) => Effect.Effect<RepositoryConversationOlderAnswer>;
  /** Asks a pull request's viewed marks again as GitHub took a mark the member changed, under Instant surfaces in its workspace, so what is kept of them across a launch is the mark as changed; answers once that read has landed. */
  readonly viewedWritten: (params: RepositoryPullRequestParams) => Effect.Effect<void>;
}

export interface RepositoryPullRequestPartsDependencies {
  /** Whether the account gate stands open, so a part may be asked. */
  readonly gate: () => boolean;
  readonly focus: WindowFocus;
  /** One ask of each part of `key`'s pull request: what the service answered, or why there is none. */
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
  /** When GitHub last said a pull request moved, followed for each pull request a window holds. */
  readonly moved: {
    /** The read of `key`'s moves sealed for `userId`, its rows inline at the poll address where it polls, held past `after` where it names one. */
    readonly seal: (
      key: RepositoryPullRequestKey,
      poll: boolean,
      userId: string,
      after?: string,
    ) => Effect.Effect<RepositoryPullRequestMovedLiveAnswer | { readonly failure: string }>;
    /** The account signed in, which every seal names; none while nobody is. */
    readonly accountId: () => string | undefined;
  };
  /** The pull requests refused this session, and where their parts are kept (`pullRequestRefusals`); none stands its own, keeping nothing. */
  readonly refusals?: PullRequestRefusals | undefined;
  /** Whether Instant surfaces is on in the workspace named, which asks again only what a move of its checks moved; off where none is handed. */
  readonly instantIn?: ((workspaceId: string) => boolean) | undefined;
  /** How each part's slice is told, whole, each time any of its keys moves. */
  readonly tell: {
    readonly [Slice in keyof AppRepositoryPullRequestParts]: (
      held: AppRepositoryPullRequestParts[Slice],
    ) => void;
  };
}

/** One part's fetch as the windows' holds, Try again, and the list's moves reach it, by its key, whatever it holds. */
type PartFetchOf<Key> = Omit<HeldFetch<Key, unknown>, "answered" | "paged">;

/** Where a repository key's part stands on its slice: under the workspace, then the repository, then the number. */
function repositoryPathOf(key: RepositoryPullRequestKey): readonly [string, string, string] {
  return [key.workspaceId, key.repository, String(key.number)];
}

/** The key of the pull request a window named by its repository and number, whatever else it named beside them. */
export function repositoryKeyOf(params: RepositoryPullRequestParams): RepositoryPullRequestKey {
  const { workspaceId, repository, number } = params;

  return new RepositoryPullRequestKey({ workspaceId, repository, number });
}

/** Which of a pull request's parts a move asks again: the four that move with it, or those its checks move where they alone did, and its viewed marks. */
interface MoveAsks {
  readonly moved: boolean;
  readonly checksAlone: boolean;
  readonly pushed: boolean;
}

/**
 * What a move GitHub said asks again of a pull request's parts: all four
 * that move with it where it moved, and its viewed marks where its head did
 * too; nothing at the first answer, which stands where the parts were just
 * asked. Its checks alone moved where both answers say when more than its
 * checks last moved, and that stood still at the same head; a service that
 * says none, or a row no such delivery moved yet, asks all four.
 */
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

/** What a part holds after an ask: the answer, but where it failed over an answer the part already held, nothing, so that answer stands. */
function keptOver<Answer extends object>(
  answer: Answer,
  held: Answer | undefined,
): Option.Option<Answer> {
  if (!("failure" in answer)) return Option.some(answer);

  return held !== undefined && !("failure" in held) ? Option.none() : Option.some(answer);
}

/** The failures that say the reader may no longer read the pull request at all: no member of its workspace, or a repository the workspace no longer reaches. */
const DENIED: ReadonlySet<unknown> = new Set([
  REPOSITORY_PULL_REQUEST_CALL_FAILURE.NOT_FOUND,
  REPOSITORY_PULL_REQUEST_CALL_FAILURE.REPOSITORY_NOT_REACHABLE,
]);

/** A pull request refused as out of the reader's reach, as each part's answer view spells it. */
const REFUSED = { failure: REPOSITORY_PULL_REQUEST_CALL_FAILURE.NOT_FOUND } as const;

/** Whether an answer is a refusal that the reader may no longer read the pull request (`DENIED`). */
export function isDenied<Answer extends object>(answer: Answer): boolean {
  return "failure" in answer && DENIED.has(answer.failure);
}

/**
 * What a part held by its repository holds after an ask: as `keptOver`
 * keeps it, but that a refusal saying the reader may no longer read the
 * pull request takes the place of what it held, so nothing read before
 * their access went stays drawn, and its kept copy is let go
 * (`heldFetch`'s `denied`).
 */
function deniedOrKeptOver<Answer extends object>(
  answer: Answer,
  held: Answer | undefined,
): Option.Option<Answer> {
  return isDenied(answer) ? Option.some(answer) : keptOver(answer, held);
}

type Check = NonNullable<
  Answered<RepositoryOverviewChecksAnswerView>["pullRequest"]
>["checks"][number];

/** Each check by its app, then its name; none where two share both, which no merge can tell apart. */
function checksByKey(checks: readonly Check[]): Map<string | null, Map<string, Check>> | undefined {
  const byApp = new Map<string | null, Map<string, Check>>();

  for (const check of checks) {
    const byName = byApp.get(check.app) ?? new Map<string, Check>();

    if (byName.has(check.name)) return undefined;
    byApp.set(check.app, byName.set(check.name, check));
  }

  return byApp;
}

/**
 * What the checks hold after an ask under Instant surfaces: as
 * `deniedOrKeptOver` lays it, but merged by each check's app and name over
 * those held, so a check that did not move stands as the one held and only
 * those that moved are new; the answer whole where either side names two
 * checks alike, which no merge can tell apart.
 */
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

/** A conversation held with its cursor let go, so its next ask reads the newest page whole. */
function withoutCursor<Conversation extends { readonly cursor?: string }>(
  conversation: Conversation,
): Omit<Conversation, "cursor"> {
  const { cursor: _cursor, ...rest } = conversation;

  return rest;
}

/** How many pull requests' parts are kept across a launch, those opened most recently, each part apart. */
const KEPT_PULL_REQUESTS = 20;

/** The room a kept conversation's entries may fill, short of a kept answer's, for what stands beside them. */
const KEPT_ENTRIES_CHARACTERS = HELD_KEPT_CHARACTERS_EACH - 16 * 1024;

/** An answer view's answer, the failure ruled out. */
type Answered<View> = Exclude<View, { readonly failure: unknown }>;

/** The names a pull request's parts are kept under across a launch (`held_read`), each part apart. */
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

/** The name an agent's published pull request is kept under across a launch (`held_read`), by the agent. */
const KEPT_AGENT_PUBLISHED_READ = "agentPullRequestPublished";

/** How many agents' published pull requests are kept across a launch, those held most recently. */
const KEPT_AGENT_PUBLISHED = 50;

/** Where a pull request's kept read stands in the store (`held-kept.ts`): its workspace, repository, and number, as one JSON key. */
export function keptKeyOf(key: RepositoryPullRequestKey): string {
  return JSON.stringify([key.workspaceId, key.repository, key.number]);
}

/** The pull requests refused this session as no longer the reader's to read, and where the device keeps their parts. */
export interface PullRequestRefusals {
  /** Where the parts and chapters are kept, which keeps and lays back nothing of a pull request refused; none where the platform keeps none. */
  readonly store: HeldKeptStore | undefined;
  /** Marks `key`'s pull request refused, whichever part or follow said so, letting go of every part of it the device kept, and, as it is first marked, telling the reads that hold it (`heard`). */
  readonly refuse: (key: RepositoryPullRequestKey) => Effect.Effect<void>;
  /** Whether `key`'s pull request stands refused, so every read of it stands as the refusal, drawn and kept as nothing it read. */
  readonly refused: (key: RepositoryPullRequestKey) => boolean;
  /** Lets go of the mark on `key`'s pull request, as a Try again asks it anew. */
  readonly asked: (key: RepositoryPullRequestKey) => void;
  /** Lets go of every mark, as the session ends, so the next account signed in reads every pull request anew. */
  readonly ended: () => void;
  /** Adds what a pull request first marked refused tells, as the parts and the chapters let go of the answers they hold of it. */
  readonly heard: (marked: (key: RepositoryPullRequestKey) => Effect.Effect<void>) => void;
}

/**
 * The pull requests' refusals, with one rule: a pull request refused is
 * marked, every part of it the device kept in `store` let go of, and the
 * reads holding it told as it is first marked; while it stands marked
 * nothing of it is kept or laid back, and every read of it stands as the
 * refusal, so an answer still on its way as it was refused never draws or
 * keeps what the reader may no longer read; a Try again lets go of the
 * mark, and so does the session's end. Note that one stands for the host's
 * life, shared by the parts and the chapters, so a refusal either hears
 * reaches both.
 */
export function pullRequestRefusals(store?: HeldKeptStore): PullRequestRefusals {
  /** The keys of the pull requests refused this session, as the store names them. */
  const refused = new Set<string>();
  /** What a pull request first marked refused tells, each read holding it adding its own. */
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
            ...turningOf(store),
          },
    refuse: (key) =>
      Effect.suspend(() => {
        const keyOf = keptKeyOf(key);
        const first = !refused.has(keyOf);
        refused.add(keyOf);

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
    asked: (key) => void refused.delete(keptKeyOf(key)),
    ended: () => refused.clear(),
    heard: (told) => void marked.push(told),
  };
}

/** Whether `view` holds an answer rather than a failure. */
function isAnswered<View extends object>(view: View): view is Answered<View> {
  return !("failure" in view);
}

/**
 * One part of each pull request kept in `store` under `read`: its answer
 * as `keptOf` trims it, never a failure, which stands only for the session
 * it failed in, so a part that never answered is asked as before; a refusal
 * that the reader may no longer read it lets go of what was kept
 * (`heldFetch`'s `denied`).
 */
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
    ...turningOf(kept),
  };
}

/**
 * What a conversation keeps across a launch: its newest entries that fit a
 * kept answer's room, no more than one answer carries, those left out
 * counted among the earlier ones left on GitHub, as the service counts those
 * past its own bound, and no cursor where any was left out. Note that each
 * entry is measured alone, from the newest back, as a transcript's messages
 * are.
 */
function keptConversation<Answer extends typeof agentOverviewConversationAnswerSchema.Type>(
  answer: Answer,
): Answer {
  const { pullRequest } = answer;

  if (pullRequest === null) return answer;
  const { conversation } = pullRequest;
  let room = KEPT_ENTRIES_CHARACTERS;
  let from = conversation.length;
  // Note that a conversation read in pages may hold more entries than one answer carries, so it keeps no more than one answer would.
  const floor = Math.max(0, conversation.length - OVERVIEW_BOUNDS.MAX_ENTRIES);

  while (from > floor) {
    const size = JSON.stringify(conversation[from - 1]).length;

    if (size > room) break;
    room -= size;
    from -= 1;
  }

  if (from === 0) return answer;
  // Note that a trimmed copy keeps no cursor, since its cursor vouches for entries it left out, and the service counts the earlier ones from where that cursor's page began, so the next launch reads the newest page whole.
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

/** The parts a Pull request tab draws first kept in `store` across a launch: the pull request, its checks, its conversation, its changed files, its published line, its pickers' options, and its viewed marks. */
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

/**
 * What an agent published kept in `store` across a launch, by the agent:
 * its answer, never a failure, which stands only for the session it failed
 * in, so an agent whose read never answered is asked as before.
 */
export function keptAgentPublished(
  store: HeldKeptStore,
): HeldKept<string, AgentPullRequestAnswerView> {
  const kept = keptHeld(store, {
    read: KEPT_AGENT_PUBLISHED_READ,
    version: 1,
    entries: KEPT_AGENT_PUBLISHED,
    keyOf: (agentId: string) => agentId,
    schema: agentPullRequestAnswerSchema,
    keptOf: (answer: Answered<AgentPullRequestAnswerView>) => answer,
    rowsOf: (answer: Answered<AgentPullRequestAnswerView>) => answer,
  });

  return {
    loaded: kept.loaded,
    keep: (key, rows) => (isAnswered(rows) ? kept.keep(key, rows) : Effect.void),
    forget: kept.forget,
    ...turningOf(kept),
  };
}

/** Whether an agent's read was refused as the reader may no longer read the agent. */
function agentDenied(answer: AgentPullRequestAnswerView): boolean {
  return "failure" in answer && answer.failure === AGENT_CALL_FAILURE.NOT_FOUND;
}

/** Whether viewed marks are no longer the member's to draw: the pull request refused, or GitHub answering no marks, as one asking the member to sign in again, whose kept copy is let go so a launch never draws marks no read confirms. */
function viewedDenied(answer: RepositoryPullRequestViewedAnswerView): boolean {
  return (
    isDenied(answer) || ("outcome" in answer && answer.outcome !== PULL_REQUEST_WRITE_OUTCOME.DONE)
  );
}

/**
 * What the viewed marks hold after an ask under Instant surfaces: every
 * answer, a failure among them, as without it, but each file's mark that
 * stands as held, by its path and state, is the one held, so a live answer
 * leaves the marks that did not move as they were drawn.
 */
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

/** The head a pull request's changed files were read at, where they answered and said it. */
function changesHeadOf(answer: RepositoryChangesAnswerView | undefined): string | undefined {
  return answer === undefined || "failure" in answer ? undefined : answer.pullRequest?.headSha;
}

/** The head a pull request's overview names, where it answered and said it. */
function overviewHeadOf(answer: RepositoryOverviewPullRequestAnswerView): string | undefined {
  return "failure" in answer ? undefined : answer.pullRequest?.merging?.headSha;
}

/** A focus no read hears, for a part asked again on its own causes alone. */
const UNHEARD_FOCUS: WindowFocus = {
  raise: Effect.void,
  heard: Effect.succeed(Stream.never),
};

/** Whether the list says a pull request moved: its state, checks, merge queue, or head. */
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

/** What a drawing of the list moved: the agents whose status moved, those it names a pull request of anew, and the addresses of the pull requests whose line moved or left. */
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

/**
 * Follows the address of each agent's pull request the list names across
 * its drawings: each drawing laid over the addresses held, answering each
 * agent's address as the drawing before it left it, so a pull request its
 * line no longer names is still heard as left.
 */
function agentAddresses(): (
  listing: PullRequestListing,
) => (agentId: string) => string | undefined {
  /** The address of each agent's pull request the list names, as the drawings so far left it. */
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

/** What each agent the windows hold published, for as long as the scope that made it stands. */
export function agentPullRequests(
  dependencies: AgentPullRequestsDependencies,
): Effect.Effect<PullRequestParts<{ readonly agentId: string }>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { gate, focus, ask, tell } = dependencies;
    /** Each held agent's pull request's address, as its read last answered it. */
    const urls = new Map<string, string>();
    const instantOf = (agentId: string) => dependencies.instantOf?.(agentId) === true;

    const published = yield* heldFetch<typeof LIVE_READ.PULL_REQUEST_PUBLISHED, string>({
      kept: dependencies.kept === undefined ? NOT_STORED : gatedKept(dependencies.kept, instantOf),
      // Note that an agent the reader may no longer read lets go of its kept copy, so a launch never draws what it published.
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

          // Note that under Instant surfaces a refusal of the agent takes the place of what it held, kept copy among it, as a pull request's refusal does.
          return instantOf(agentId) && agentDenied(answer)
            ? Option.some(answer)
            : keptOver(answer, held);
        }),
      // Note that under Instant surfaces a failure to answer is weighed again against what stands as it lands, so a kept copy laid while it was out, as Instant surfaces turns on, stands rather than the failure; a refusal of the agent still takes its place.
      landing: (agentId, answer, held) =>
        instantOf(agentId) && !agentDenied(answer)
          ? Option.getOrUndefined(keptOver(answer, held))
          : answer,
      tell,
    });

    const addresses = agentAddresses();

    // Note that a drawing that starts the list anew asks nothing, since nothing moved yet that a read was asked before.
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
      retry: ({ agentId }) => published.retry(agentId),
      open: published.open,
      end: published.end,
    };
  });
}

/**
 * The parts of the pull requests the windows hold by their repository and
 * number, for as long as the scope that made them stands: asked as a window
 * first holds one, as a window comes forward, and on its own Try again, and
 * asked again as GitHub says the pull request moved.
 */
export function repositoryPullRequestParts(
  dependencies: RepositoryPullRequestPartsDependencies,
): Effect.Effect<RepositoryPullRequestParts, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { gate, focus, ask, tell } = dependencies;
    const refusals = dependencies.refusals ?? pullRequestRefusals();
    const instantIn = (workspaceId: string) => dependencies.instantIn?.(workspaceId) === true;
    const kept = refusals.store === undefined ? undefined : keptParts(refusals.store);

    /** A part kept only where Instant surfaces is on in its pull request's workspace (`gatedKept`), so with it off the part waits on the service as before. */
    const keptInstant = <Rows>(part: HeldKept<RepositoryPullRequestKey, Rows> | undefined) =>
      part === undefined
        ? NOT_STORED
        : gatedKept(part, (key: RepositoryPullRequestKey) => instantIn(key.workspaceId));

    // Note that a pull request first refused, whichever part, follow, or the chapters heard it, asks every part a window holds again, so what each draws stands as the refusal; `fetches` is read as one lands, once every part stands.
    // Note that each part lets go of the service's last answer too, as its kept copy was let go, so an ask still out as a Try again lets go of the refusal, and a window let go before it lands, keeps nothing read before it.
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

    /** One ask of a part, laid as `over` lays it: a refusal refusing the whole pull request, and any answer while it stands refused laid as that refusal. */
    const askedOver =
      <View extends object>(
        ask: (key: RepositoryPullRequestKey, held: View | undefined) => Effect.Effect<View>,
        over: (answer: View, held: View | undefined) => Option.Option<View> = deniedOrKeptOver,
      ) =>
      (key: RepositoryPullRequestKey, held: View | undefined): Effect.Effect<Option.Option<View>> =>
        Effect.flatMap(ask(key, held), (answer) => {
          if (isDenied(answer)) return Effect.as(refusals.refuse(key), Option.some(answer));

          if (refusals.refused(key)) {
            // SAFETY: every part's answer view refuses a pull request out of the reader's reach as `not-found`, one of its own failures.
            return Effect.succeed(Option.some(REFUSED as View));
          }

          return Effect.succeed(over(answer, held));
        });

    /** The head each pull request a window holds last named, by its follow or its overview's answer, which its changed files are read at. */
    const heads = MutableHashMap.empty<RepositoryPullRequestKey, string>();
    /** The pull requests whose viewed marks a mark GitHub took asks again, whose read keeps the marks held where it fails short of a refusal, since the write already confirmed them. */
    const viewedRewritten = MutableHashSet.empty<RepositoryPullRequestKey>();
    /** The pull requests whose changed files a Try again or a Refresh asks again whatever head they were read at. */
    const forced = MutableHashSet.empty<RepositoryPullRequestKey>();
    /** The pull requests whose conversation a move asked again and no read since has answered, each by the move that asked it last, so a move of the checks alone asks it again rather than leaving a comment it missed undrawn. */
    const conversationOwed = MutableHashMap.empty<RepositoryPullRequestKey, number>();
    /** The entry each conversation's newest run began at, where older pages a reader scrolled to are held below it, which a page read past its cursor counts the earlier entries from (`conversationJoined`'s `runFrom`). */
    const conversationRuns = MutableHashMap.empty<RepositoryPullRequestKey, string>();
    let moves = 0;

    /**
     * One ask of the conversation: under Instant surfaces its newest page,
     * past the cursor the entries held were read to where they name one,
     * asked again whole where what it answered past it does not join them
     * (`conversationJoins`); else its newest entries up to the bound, as
     * every build before paging asks. Note that an ask settles what a move
     * owed of the conversation where it answered, unless another move asked
     * it again while it was out.
     */
    const askConversation = (
      key: RepositoryPullRequestKey,
      held: RepositoryOverviewConversationAnswerView | undefined,
    ) =>
      Effect.suspend(() => {
        const due = Option.getOrUndefined(MutableHashMap.get(conversationOwed, key));

        const cursor =
          held === undefined || "failure" in held ? undefined : held.pullRequest?.cursor;

        const newest = { page: CONVERSATION_PAGE.NEWEST };

        const asked = !instantIn(key.workspaceId)
          ? ask.conversation(key)
          : Effect.flatMap(ask.conversation(key, { ...newest, cursor }), (answer) =>
              conversationJoins(answer, held)
                ? Effect.succeed(answer)
                : ask.conversation(key, newest),
            );

        return Effect.tap(asked, (answer) =>
          Effect.sync(() => {
            const owed = Option.getOrUndefined(MutableHashMap.get(conversationOwed, key));

            if (!("failure" in answer) && owed === due)
              MutableHashMap.remove(conversationOwed, key);
          }),
        );
      });

    /**
     * One ask of the changed files, but none where they already stand
     * answered at the head the pull request last named, unless a Try again
     * asked or it stands refused, so a window holding them again, or a head
     * heard twice for one push, reads no diff it holds. Note that a head
     * not yet heard this session asks, as a launch's kept copy does.
     */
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

    // Note that the changed files, which may be large, are asked as a window holds them, as a head heard moves past the one they were read at, on Try again, and on focus only while they hold no answer.
    const changes = yield* heldFetch<
      typeof LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES,
      RepositoryPullRequestKey
    >({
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

    /** `head` heard as `key`'s, asking its changed files again where it is new and they are not known to stand at it; a head heard again asks nothing, so an answer that lags GitHub's head is asked once for it, not on every poll. */
    const headHeard = (key: RepositoryPullRequestKey, head: string) =>
      Effect.suspend(() => {
        if (Option.getOrUndefined(MutableHashMap.get(heads, key)) === head) return Effect.void;
        MutableHashMap.set(heads, key, head);
        const held = changes.rowsOf(key);

        // Note that an answer that cannot say its head, as one read while GitHub's metadata failed, is asked again too, since it cannot confirm it stands at this one.
        return held === undefined || changesHeadOf(held) === head
          ? Effect.void
          : changes.wake((other) => Equal.equals(other, key));
      });

    const pullRequest = yield* heldFetch<
      typeof LIVE_READ.REPOSITORY_PULL_REQUEST,
      RepositoryPullRequestKey
    >({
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
      empty: NO_KEYS_HELD,
      path: repositoryPathOf,
      gate,
      focus,
      fetch: (key, held) =>
        askedOver(ask.checks, instantIn(key.workspaceId) ? checksMergedOver : deniedOrKeptOver)(
          key,
          held,
        ),
      denied: isDenied,
      kept: kept?.checks ?? NOT_STORED,
      tell: tell[LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS],
    });

    const conversation = yield* heldFetch<
      typeof LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION,
      RepositoryPullRequestKey
    >({
      empty: NO_KEYS_HELD,
      path: repositoryPathOf,
      gate,
      focus,
      fetch: askedOver(askConversation),
      // Note that under Instant surfaces the answer is joined onto the entries standing as it lands, so an older page laid while it was out stands (`conversationOlder`).
      landing: (key, answer, held) => {
        if (!instantIn(key.workspaceId) || "failure" in answer) return answer;
        const run = Option.getOrUndefined(MutableHashMap.get(conversationRuns, key));
        const joined = conversationJoined(answer, held, run);

        // Note that a page read whole stands in place of every entry held, the older pages among them, so its run begins at its own first entry.
        if (joined !== undefined && answer.pullRequest?.after === undefined) {
          MutableHashMap.remove(conversationRuns, key);
        }

        return joined;
      },
      denied: isDenied,
      kept: kept?.conversation ?? NOT_STORED,
      tell: tell[LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION],
    });

    const published = yield* heldFetch<
      typeof LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED,
      RepositoryPullRequestKey
    >({
      empty: NO_KEYS_HELD,
      path: repositoryPathOf,
      gate,
      focus,
      fetch: askedOver(ask.published),
      denied: isDenied,
      kept: keptInstant(kept?.published),
      tell: tell[LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED],
    });

    const reviewOptions = yield* heldFetch<
      typeof LIVE_READ.REPOSITORY_REVIEW_OPTIONS,
      RepositoryPullRequestKey
    >({
      empty: NO_KEYS_HELD,
      path: repositoryPathOf,
      gate,
      focus,
      fetch: askedOver(ask.reviewOptions),
      denied: isDenied,
      kept: keptInstant(kept?.reviewOptions),
      tell: tell[LIVE_READ.REPOSITORY_REVIEW_OPTIONS],
    });

    const viewed = yield* heldFetch<
      typeof LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED,
      RepositoryPullRequestKey
    >({
      empty: NO_KEYS_HELD,
      path: repositoryPathOf,
      gate,
      focus,
      // Note that the viewed marks hold every answer, a failure among them, since marks a later read could not confirm are not drawn; under Instant surfaces those that did not move stand as held.
      fetch: (key, held) =>
        Effect.suspend(() => {
          const rewritten = MutableHashSet.has(viewedRewritten, key);
          MutableHashSet.remove(viewedRewritten, key);

          // Note that the read a mark GitHub took asks keeps the marks held where it fails, as one timing out, but for a refusal, so a toggle never hides the other files' marks.
          const over = !instantIn(key.workspaceId)
            ? (answer: RepositoryPullRequestViewedAnswerView) => Option.some(answer)
            : rewritten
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
      denied: viewedDenied,
      kept: keptInstant(kept?.viewed),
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

    /** The parts asked again together as GitHub says the pull request moved. */
    const moving: readonly PartFetchOf<RepositoryPullRequestKey>[] = [
      pullRequest,
      checks,
      conversation,
      published,
    ];

    /** The parts a move of its checks alone asks again under Instant surfaces: all but the conversation, since the pull request and the published line carry the checks' summary and the merge state they move. */
    const checksMoving: readonly PartFetchOf<RepositoryPullRequestKey>[] = [
      pullRequest,
      checks,
      published,
    ];

    const follows = yield* FiberMap.make<RepositoryPullRequestKey>();

    /** How many of the windows' holds of a part stand on each pull request, which its follow stands for. */
    const holders = MutableHashMap.empty<RepositoryPullRequestKey, number>();

    const holdersOf = (key: RepositoryPullRequestKey) =>
      Option.getOrElse(MutableHashMap.get(holders, key), () => 0);

    /** `key`'s moves followed until let go, its parts asked again as each lands. */
    const followMoved = (key: RepositoryPullRequestKey): Effect.Effect<void> => {
      // The account the follow starts for, which every seal names, so one under another's session is refused as signed out.
      const userId = dependencies.moved.accountId();
      /** Whether that account still stands signed in behind an open gate. */
      const stands = () => gate() && dependencies.moved.accountId() === userId;
      const named = (other: RepositoryPullRequestKey) => Equal.equals(other, key);
      let last: PullRequestMoved | null | undefined;

      return pushLive({
        seal: (poll, after) =>
          gate() && userId !== undefined
            ? dependencies.moved.seal(key, poll, userId, after).pipe(
                // Note that a follow refused as the reader may no longer read the pull request lets go of it whole, as a part's refusal does.
                Effect.tap((sealed) =>
                  "failure" in sealed && isDenied(sealed) ? refusals.refuse(key) : Effect.void,
                ),
                Effect.map((sealed) =>
                  "failure" in sealed ? pushedFailure(sealed, stands()) : sealed,
                ),
              )
            : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
        decode: (parts) => pullRequestMovedOfLive(parts.moved),
        publish: (now) =>
          Effect.suspend(() => {
            if (now === undefined) return Effect.void;
            const { moved, checksAlone, pushed } = movedSince(last, now);
            last = now;
            const owed = MutableHashMap.has(conversationOwed, key);

            const asking =
              checksAlone && instantIn(key.workspaceId) && !owed ? checksMoving : moving;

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

    /** Holds `key`'s moves for the caller's scope, following them unless they stand; let go with the last hold. */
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

    /** Every held pull request's moves followed anew, as the account gate opening asks. */
    const reopen = Effect.suspend(() =>
      Effect.forEach(
        [...MutableHashMap.keys(holders)],
        (key) => FiberMap.run(follows, key, followMoved(key)),
        { discard: true },
      ),
    );

    /**
     * The page older than `before` read and laid below the entries held
     * (`conversationOlderLaid`), apart from the conversation's own fetch, so
     * an ask of its newest page out meanwhile is not dropped, and lays its
     * answer over this page as it lands. Nothing is laid where the pull
     * request was refused while it was out, as every part's answer is laid
     * then (`askedOver`), or where Instant surfaces went off meanwhile. Note
     * that a page read empty is read below an entry the service no longer
     * reads, as one deleted, or below the oldest it pages, the rest it
     * counts being review threads past what it reads: where its count of
     * the earlier entries is the one held, nothing pageable stands below, so
     * nothing is laid and the windows link the rest on GitHub; where it
     * moved while the entries still begin at `before`, what is held no
     * longer stands as read, so it is read whole again, past no cursor.
     */
    const conversationOlder = ({
      before,
      ...params
    }: RepositoryConversationOlderParams): Effect.Effect<RepositoryConversationOlderAnswer> =>
      Effect.suspend(() => {
        const key = repositoryKeyOf(params);

        if (!instantIn(key.workspaceId)) return Effect.succeed({ landed: false });

        return Effect.flatMap(
          ask.conversation(key, { page: CONVERSATION_PAGE.OLDER, cursor: before }),
          (answer): Effect.Effect<RepositoryConversationOlderAnswer> => {
            if (isDenied(answer)) return Effect.as(refusals.refuse(key), REFUSED);

            if (refusals.refused(key)) return Effect.succeed(REFUSED);

            if ("failure" in answer) return Effect.succeed({ failure: answer.failure });

            if (!instantIn(key.workspaceId)) return Effect.succeed({ landed: false });
            const read = answer.pullRequest;

            if (read !== null && read.conversation.length === 0) {
              const held = conversation.rowsOf(key);
              const stood = held === undefined || "failure" in held ? null : held.pullRequest;

              // Note that a page answered after the entries moved past where it was read below says nothing of them, as a page with entries is laid only where they still begin there.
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
      conversationOlder,
      viewedWritten: (params) =>
        Effect.suspend(() => {
          const key = repositoryKeyOf(params);

          if (!instantIn(key.workspaceId)) return Effect.void;
          MutableHashSet.add(viewedRewritten, key);

          // Note that it answers once that read has landed, so a caller awaiting the change, as the phone does, reads the marks it laid and asks no second read of its own.
          return viewed.retry(key);
        }),
      hold: (params) =>
        Effect.andThen(
          holdMoved(repositoryKeyOf(params)),
          fetches[params.part].hold(repositoryKeyOf(params)),
        ),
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
        }),
        Effect.andThen(
          FiberMap.clear(follows),
          Effect.forEach(every, (fetch) => fetch.end, { discard: true }),
        ),
      ),
    };
  });
}
