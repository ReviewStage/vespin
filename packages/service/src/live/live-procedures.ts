/**
 * live-procedures.ts -- the reads the desktop follows, each answered polled for the account the bearer names and held until its rows move.
 *
 * `GET /api/live/inbox` answers what waits on the developer across the
 * account as statements, one per part of the account inbox's answer, each
 * with its rows inline at the poll address (`live-wire.ts`). The caller is
 * resolved first, on the resource's implementer, and each statement is
 * built with that account's id in it, as its held read's is, so it reads
 * that account's rows and no other's. A read that names where its rows
 * last stood (`after`) is held until they move past it, each look reading
 * only the digests Postgres computes of them, or answered unchanged at the
 * hold's end, its digests and no rows, and the desktop asks again
 * (`sealedParts`). The hold looks again every 3 s, or every
 * second for a read someone watches move, or, for a read Sync wakes,
 * whenever a write to its topics lands, and
 * then answers with that write's txid (`liveQueryParts`). The account's
 * inbox is one such read (`accountInboxRead`).
 *
 * `GET /api/live/tasks` answers the task list the same way: the tasks the
 * account reaches and every agent of them, as statements
 * built with the account's id (`task-list-live.ts`), woken by a write to
 * the account's topic or to one of its workspaces' (`tasksRead`). Asked
 * with `&sync=`, it is answered in delta mode (`liveDeltaParts`): the rows
 * that moved past the reader's sync id alone, with the ids of those that
 * stand no longer for it and the sync id to ask past next, held until
 * something of the reader's moves; or whole, with that sync id, to a reader
 * that names none, is too far behind, or whose admission to the rows moved,
 * and to a build that reads pages, whole a few tasks at a time, each page
 * naming the next (`LIVE_POLL.PAGE`, `live-pages.ts`), as the account's
 * inbox items are answered too.
 * `GET /api/live/task-rows?id=` answers one task and every agent of it, by
 * the task or the agent `id` names, as the task list's statements narrowed
 * to it (`taskRowsRead`), for a window that opens one the list does not
 * hold; one the account does not reach answers no rows.
 * `GET /api/live/task-search?query=` answers the few tasks the query finds
 * by their name or key, the latest changed first, and every agent of them,
 * the same way (`taskSearchRead`), for a window searching tasks the list may
 * not hold.
 * `GET /api/live/inbox-search?query=` answers the inbox items the query
 * finds by their title, their threads' words, or their holder's name, of
 * any age, the latest changed first and at most 50, each as the account's
 * inbox items carry one (`inboxSearchRead`), for a client searching past
 * the items it holds.
 * `GET /api/live/task-page?workspaceId=` answers one page of a workspace's
 * settled tasks and every agent of them, the newest finished first, past
 * `beforeAt` and `beforeId` where named (`taskPageRead`), for a list that
 * shows finished work the task list does not hold.
 * `GET /api/live/inbox-older` answers one page of the account's settled
 * inbox items older than its inbox items read carries, the latest changed
 * first, past `before` where named, each whole as that read answers it,
 * with the page after it beside them (`inboxOlderRead`), for an Inbox that
 * lists items past what that read holds.
 * `GET /api/live/task-relations?id=` answers the tasks related to the task
 * `id` names, its sub-tasks, its parent, and its blocks, and every agent of
 * them, the same way (`taskRelationsRead`), for a window drawing an open or
 * hovered task's relations past the list it holds.
 * `GET /api/live/person-page?workspaceId=&personId=` answers how many of a
 * person's tasks and agents the account reads, and a page of the newest
 * with every agent of them (`personPageRead`), for their page.
 *
 * `GET /api/live/task-record?id=` answers one task's description, pages, and calls
 * the same way, one statement a part that marks where it stands
 * (`task-record-live.ts`), after the task is read as the account, so one it
 * does not reach is not found, as its own read answers, woken by a write
 * that names the task (`taskRecordRead`), as its pages and its history are.
 * `GET /api/live/task-comments?id=` answers its description's own comment threads,
 * or with `&page=` one page's on every version, as three statements, the
 * threads, their entries, and the files their comments carry
 * (`reads/task-comments.ts`), the same way and woken the same way
 * (`taskCommentsRead`).
 * `GET /api/live/manager-chat?id=` answers one page of a Manager's chat,
 * its newest messages or with `&before=` those older than a `seq`, as one
 * statement, woken by a write that names the agent (`managerChatRead`).
 * `GET /api/live/manager-threads` answers one page of the Manager chat
 * threads the account is in across every Manager it reaches, the latest
 * active first or with `?before=` those last active before a `seq`, as two
 * statements, its threads and their roots' and latest replies' messages,
 * woken by its own marks and by a write that names any of those Managers
 * (`managerThreadsRead`).
 * `GET /api/live/agent-followers?id=` answers a Manager's followers, its
 * owner and the rest with their machines switch, as two statements, woken
 * by a write that names the agent (`agentFollowersRead`).
 * `GET /api/live/task-browser-tabs?id=` answers its Browser tabs as one
 * statement, the agent's pointer on each among them, woken by a write that
 * names the task, so a window draws the pointer moving within a moment of
 * the agent's action; a takeover is delivered as it stands and lapsed by
 * the reader, since no statement reads the clock.
 *
 * `GET /api/live/mac-commands?kinds=` answers the commands of those kinds
 * no Mac of the account has claimed, as one statement, for the Mac to claim
 * each by its id (`../agents/machine-commands-procedures.ts`), woken by a write
 * to any command of the account (`machineCommandsRead`).
 *
 * `GET /api/live/sidebar` answers the account's sidebar sections, the tasks
 * and agents in them, and its pinned repositories as four, woken by a write
 * to any of them (`sidebarRead`).
 *
 * `GET /api/live/workspaces` answers the account's workspaces the same way,
 * as two statements: the workspaces, and the GitHub installations connected
 * to them, woken as the task list is (`workspacesRead`). `GET /api/live/workspace-members?workspaceId=` answers one
 * workspace's people as two, its members and who its work names but left,
 * after the account is read as a member of it, so a workspace it is not in
 * is not found, as its held read answers.
 * `GET /api/live/workspace-invitations?workspaceId=` answers its pending
 * invitations as one, to an owner or an admin of it alone, with the origin
 * each accept link is built on, which the desktop needs since it builds the
 * links itself. Both are woken by a write to the workspace's topic
 * (`workspaceMembersRead`, `workspaceInvitationsRead`).
 * `GET /api/live/workspace-memories?workspaceId=` answers its memories as
 * one, each with its keeper's name and whether the reader may forget it,
 * after the account is read as a member of it, so a workspace it is not in
 * is not found; woken by a memory kept, corrected, or forgotten, and by the
 * reader's own membership moving (`workspaceMemoriesRead`).
 * `GET /api/live/hosts` answers the account's hosts as one, with the install
 * script's address on the origin the request reached; woken by a host
 * enrolled, approved, renamed, removed, or moving through an update
 * (`hostsRead`).
 * `GET /api/live/machines` answers the account's machines as one, each with
 * its own settings for agents' commands and apps; woken by a machine
 * joining, removed, its settings changed, or its app coming or going
 * (`machinesRead`).
 * `GET /api/live/machine-asks` answers the asks the account's machines hold
 * for its answer, each with the answer that stands on it, the account's own
 * alone; woken by an ask posted, answered, or taken down (`machineAsksRead`).
 * `GET /api/live/view-choices` answers the account's view choices, its own
 * and each of a workspace it is still a member of, the account's own alone;
 * woken by a choice made, changed, or forgotten (`viewChoicesRead`).
 * `GET /api/live/installed-skills?workspaceId=` answers the skills the
 * account sees there, the workspace's and its own, each with whether it may
 * manage it, on the same membership check; woken by one of them installed,
 * changed, shared, or removed, and by the reader's membership moving
 * (`installedSkillsRead`).
 * `GET /api/live/workspace-integrations?workspaceId=` answers its active
 * Sentry installations, its Slack bot, and each Slack channel's repository
 * as three, to a member of it, so a workspace it is not in is not found,
 * with whether this deployment holds each integration beside them, which no
 * statement reads; woken by an install, a disconnect, Sentry's uninstall, a
 * repository named, and the reader's own membership moving
 * (`workspaceIntegrationsRead`).
 * `GET /api/live/workspace-sandbox-moved?workspaceId=` answers its sandbox
 * size and when its install script, each repository's setup script, and
 * each run action was last saved, never a script, to a member of it; woken
 * by any of them saved or removed and the reader's own membership moving
 * (`workspaceSandboxMovedRead`).
 * `GET /api/live/workspace-environment?workspaceId=` answers its
 * environment variables, to a member of it, on the same membership check,
 * each config's value beside them and never a secret's; woken by a variable
 * added, set, made secret, or deleted, and the reader's own membership
 * moving (`workspaceEnvironmentRead`).
 *
 * `GET /api/live/automations?workspaceId=` answers a workspace's automations
 * the account reads, each with its newest run, and
 * `GET /api/live/automation-workspace-runs?workspaceId=` their newest runs,
 * one statement each; `GET /api/live/automation-runs?id=` answers one
 * automation's newest runs, after the automation is read as the account,
 * so one it does not read is not found. Each is woken by a write that names
 * the automation's workspace (`automationsRead`,
 * `automationWorkspaceRunsRead`, `automationRunsRead`).
 *
 * `GET /api/live/agent-transcript?id=` answers what one coding agent's
 * transcript is read from, or one of its workers' with `&call=` naming the
 * delegation call (`reads/agent-transcript.ts`), after the agent is read as the
 * account, each statement joined through the caller's membership of the
 * agent's workspace. A worker's delegation may not be recorded yet, as a
 * tab opened on its call is read before it is, so its statements name the
 * conversation the call will open rather than wait for it. It is woken by
 * Sync (`agentTranscriptRead`), and a reader that names where it holds
 * the newest messages (`cursor`) is answered only those written or amended
 * past it (`liveCursorParts`). Its answers are measured
 * (`transcript-metrics.ts`).
 * `GET /api/live/agent-origin?id=` answers the run of an automation that
 * started one coding agent as one statement (`agent-origin-live.ts`), after
 * the agent is read as the account, so one it does not reach is not found,
 * woken by the agent's own row (`agentOriginRead`).
 *
 * `GET /api/live/task-inbox?id=` and `GET /api/live/agent-inbox?id=` answer
 * one plan's inbox, or one agent's, the same way: its open items and its
 * latest settled ones as one statement, their threads and files as two
 * more, after the plan or the agent is read as the account, so one it does
 * not reach is not found, as its held read answers; each woken by Sync
 * (`taskInboxRead`, `agentInboxRead`).
 *
 * `GET /api/live/inbox-items?since=` answers every inbox item the account
 * reaches as four statements: where each item stands, every open one and
 * every settled one changed in the last thirty days, and those changed since the
 * reader's `since` whole, with their threads and files, as a plan's inbox
 * carries them (`inbox-store.ts`'s `accountItemsLiveStatements`). Its poll
 * is held on where the items stand alone (`ACCOUNT_INBOX_ITEMS.HELD_ON`),
 * so a reader whose `since` moved to the items it was just answered is
 * held rather than answered again; woken by Sync on the account's
 * topic (`inboxItemsRead`).
 *
 * `GET /api/live/pull-request-chapters?id=&number=` answers one coding
 * agent's pull request's newest chapters as one statement, after the agent
 * is read as the account and a token minted for its repository confirms its
 * workspace still reaches it, as the agent's own read of them admits a
 * reader, so an agent it does not reach is not
 * found; with whether the reader can generate them on a key of their own
 * beside it, which no statement can read. It is woken by a claim, finish,
 * or failure in the agent's workspace (`pullRequestChaptersRead`), so
 * another member's Generate reaches an open view without a Refresh.
 *
 * `GET /api/live/repository-pull-request-chapters?workspaceId=&repository=&number=`
 * answers the same newest chapters of one pull request by its repository
 * and number, after a token minted for the repository confirms the
 * workspace reaches it, to a member of that workspace alone, as the read of
 * them by the repository admits a reader; with the same beside, and woken
 * the same way (`repositoryPullRequestChaptersRead`).
 *
 * `GET /api/live/repository-pull-request-moved?workspaceId=&repository=&number=`
 * answers when GitHub last said one pull request moved, and its head as
 * GitHub last named it, under the repository's GitHub id, to a member of
 * the workspace once a token minted for the repository confirms the
 * workspace reaches it; woken by every delivery naming one of the
 * repository's pull requests (`repositoryPullRequestMovedRead`), so a Pull
 * request tab reads its pull request again whoever opened it.
 *
 * `GET /api/live/integration-statuses` answers every integration row the
 * account holds, each where it stands as stored, a sign-in counted under
 * way within its window from the instant the read is answered, with the
 * providers the deployment offers the account and those that take several
 * accounts beside them, which no statement can read. It is woken by a
 * sign-in begun, completed, or ended, a label, an expiry, or a disconnect
 * (`integrationStatusesRead`), so a sign-in finished in the browser reaches
 * an open view with no focus. GitHub's standing is
 * `/api/account/integrations/github`'s, read beside it.
 *
 * `GET /api/live/account-preferences` answers the account's preferences row
 * as one statement, its default agent, chapters model, and Slack
 * notifications as stored, none for an account that stored nothing, woken
 * by a write to any of them or to another column a view reads
 * (`accountPreferencesRead`), so a default chosen on another device reaches
 * an open window within one coalesce window.
 */

import type { ContractedRouter } from "@orpc/server";
import type { LiveStatement } from "@repo/database/core/live-statement";
import type { DatabaseServices } from "@repo/database/core/query";
import { readSyncWindow, SYNC_LOG, syncStanding } from "@repo/database/models/sync-log";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import { presentedClient } from "@repo/features/client-identity";
import type { HostedContract } from "@repo/features/contract";
import {
  type AnyLiveRead,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveReadInput,
  type LiveReadParams,
} from "@repo/features/live-read";
import {
  LIVE_FIRST_PAGE,
  LIVE_POLL,
  LIVE_POLL_URL,
  LIVE_READ_HOLD,
  LIVE_USER_QUERY,
  liveDigestOf,
  liveDigestOn,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import { Clock, Duration, Effect, Record as EffectRecord, Option, Predicate } from "effect";
import { SqlClient } from "effect/sql";
import { pluginWriteOrUnavailable } from "../accounts/workspace-create.js";
import { chiefsOfStaffEnsured } from "../agents/chief-of-staff.js";
import { afterResponse } from "../http/after-response.js";
import { heldUntil } from "../http/held-read.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import {
  accountMiddleware,
  type HostedProcedureContext,
  heldReadMiddleware,
  hosted,
} from "../orpc/base.js";
import { type LiveTopics, ownMovedKeys, syncMovedOf } from "../sync/live-query.js";
import { NO_TOPICS } from "../sync/watch.js";
import { LIVE_ANSWER_ATTRIBUTE, WHOLE_REASON, type WholeReason } from "./answer-span.js";
import { FirstPagesHealedAt, pageParents, pageTokenOf } from "./live-pages.js";
import {
  type BoundLiveRead,
  type PartOf,
  WATCHED_LOOK,
  WithheldHealedAt,
} from "./live-read-binding.js";
import { type LiveSealer, NO_ROWS_DIGEST, pollSealer } from "./poll-sealer.js";
import { accountInboxRead } from "./reads/account-inbox.js";
import { accountPreferencesRead } from "./reads/account-preferences.js";
import { agentFollowersRead } from "./reads/agent-followers.js";
import { agentOriginRead } from "./reads/agent-origin.js";
import { agentTranscriptRead } from "./reads/agent-transcript.js";
import {
  automationRunsRead,
  automationsRead,
  automationWorkspaceRunsRead,
} from "./reads/automations.js";
import { agentBrowserTabsRead, taskBrowserTabsRead } from "./reads/browser-tabs.js";
import { hostsRead } from "./reads/hosts.js";
import { inboxItemsRead } from "./reads/inbox-items.js";
import { inboxOlderRead } from "./reads/inbox-older.js";
import { inboxSearchRead } from "./reads/inbox-search.js";
import { inboxThreadRead } from "./reads/inbox-thread.js";
import { installedSkillsRead } from "./reads/installed-skills.js";
import { integrationStatusesRead } from "./reads/integration-statuses.js";
import { machineAsksRead } from "./reads/machine-asks.js";
import { machineCommandsRead } from "./reads/machine-commands.js";
import { machinesRead } from "./reads/machines.js";
import { managerChatRead, managerChatThreadRead } from "./reads/manager-chat.js";
import { managerThreadsRead } from "./reads/manager-threads.js";
import { agentPagesRead, taskPagesRead } from "./reads/pages.js";
import {
  pullRequestChaptersRead,
  repositoryPullRequestChaptersRead,
} from "./reads/pull-request-chapters.js";
import { repositoryPullRequestMovedRead } from "./reads/pull-request-moved.js";
import { agentInboxRead, taskInboxRead } from "./reads/scope-inbox.js";
import { sidebarRead } from "./reads/sidebar.js";
import { taskCommentsRead } from "./reads/task-comments.js";
import { taskHistoryRead } from "./reads/task-history.js";
import { taskRecordRead } from "./reads/task-record.js";
import {
  personPageRead,
  taskPageRead,
  taskRelationsRead,
  taskRowsRead,
  taskSearchRead,
  tasksRead,
} from "./reads/tasks.js";
import { viewChoicesRead } from "./reads/view-choices.js";
import { workspaceEnvironmentRead } from "./reads/workspace-environment.js";
import { workspaceIntegrationsRead } from "./reads/workspace-integrations.js";
import { workspaceInvitationsRead } from "./reads/workspace-invitations.js";
import { workspaceMembersRead } from "./reads/workspace-members.js";
import { workspaceMemoriesRead } from "./reads/workspace-memories.js";
import { workspaceSandboxMovedRead } from "./reads/workspace-sandbox-moved.js";
import { workspacesRead } from "./reads/workspaces.js";

export interface LiveProcedureSeams {
  resolveUserId: UserIdResolver;
  /** The plugin's create, for the account's first workspace, which its workspaces' read makes where none stands. */
  workspaces: WorkspaceSeams;
}

/**
 * How a poll past the reader's digest is held: looked at again each time a
 * write to its topics wakes it (`LIVE_QUERIES`), and on a clock where
 * nothing wakes it, and answered
 * unchanged after `LIVE_READ_HOLD`, well inside a function's limit and the
 * client's held deadline.
 *
 * Note that the clock looks every 3 s, because each look runs every part's
 * statement whether or not a row moved, and a window holds a read for each
 * task its Inbox lists: at every second that was most of the database's
 * traffic. A look carries only each part's digest off the database
 * (`heldParts`), but the database still reads every row to compute it. A
 * read someone watches move, an agent's transcript, a Browser tab's pointer,
 * or the commands a Mac waits to claim, still looks every second
 * (`WATCHED_LOOK`).
 */
const LIVE_POLL_HOLD = {
  LOOK: Duration.seconds(3),
  WATCHED_LOOK,
  HOLD: LIVE_READ_HOLD,
} as const;

/** How many of a read's parts are read at once: under the web pool's five connections, so one poll leaves room for the rest of its instance. */
const LIVE_PART_CONCURRENCY = 3;

/** Each part as it was read, carrying the ids of the transactions whose writes woke the hold that answered it, where any did. */
function wokenBy<Part extends string>(
  queries: Record<Part, SealedLiveQueryWire>,
  txids: readonly string[],
): Record<Part, SealedLiveQueryWire> {
  if (txids.length === 0) return queries;

  // SAFETY: every part is kept, each with the txids beside it.
  return Object.fromEntries(
    Object.entries<SealedLiveQueryWire>(queries).map(([part, sealed]) => [
      part,
      { ...sealed, txids },
    ]),
  ) as Record<Part, SealedLiveQueryWire>;
}

/** A read's parts as answered: the address it was read at, and each part's digest, with its rows where they were read. */
interface ReadParts<Part extends string> {
  readonly url: string;
  readonly queries: Record<Part, SealedLiveQueryWire>;
}

/** Which of the sealer's reads answers a part: its digest alone, its rows with it, or its rows alone. */
type PartRead = (sealer: LiveSealer) => LiveSealer["seal"];

/** Each part read now at the poll address (`pollSealer`), as `how` reads it; unavailable where it could not be read. */
function readParts<Part extends string>(
  statements: Readonly<Record<Part, LiveStatement>>,
  how: PartRead,
): Effect.Effect<ReadParts<Part>, HostedRefusal, SqlClient.SqlClient> {
  return Effect.flatMap(SqlClient.SqlClient, (sql) => {
    const sealer = pollSealer(sql);
    const read = how(sealer);

    return Effect.map(
      Effect.forEach(
        Object.entries<LiveStatement>(statements),
        ([part, statement]) => Effect.map(read(statement), (sealed) => [part, sealed] as const),
        { concurrency: LIVE_PART_CONCURRENCY },
      ),
      (sealed) => ({
        url: sealer.url,
        // SAFETY: every part of `statements` is read above, and no other.
        queries: Object.fromEntries(sealed) as Record<Part, SealedLiveQueryWire>,
      }),
    );
  }).pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE));
}

/**
 * A read held until `moved` says its digests moved, looking between waits
 * on a watch of the topics (or, where none wakes it, the look) at its
 * digests alone (`looked`), so a hold over rows that never move carries
 * none of them off the database. Once they moved, its rows are read
 * (`read`) and answered with their own digests, and with the txids of the
 * writes that woke it, which is how the desktop confirms a write once the
 * read it follows shows it. At the hold's end it looks once more, and
 * answers that look, its digests and no rows, where nothing moved. Where a
 * notification woke it, `onWoken` is handed the instant the first write was
 * heard, once the rows are read.
 */
const heldParts = /* @__PURE__ */ Effect.fnUntraced(function* <Part extends string, R>(
  looked: Effect.Effect<ReadParts<Part>, HostedRefusal, R>,
  read: Effect.Effect<ReadParts<Part>, HostedRefusal, R>,
  moved: (standing: ReadParts<Part>) => boolean,
  topics: readonly SyncTopic[],
  look: Duration.Duration,
  onWoken?: (heardAt: number) => Effect.Effect<void>,
): Effect.fn.Return<ReadParts<Part>, HostedRefusal, R> {
  const woken = yield* heldUntil(looked, moved, topics, look, LIVE_POLL_HOLD.HOLD);

  if (Option.isSome(woken)) {
    // Note that the rows are read after the look that saw them move, so they are at least as new as it, and are answered with their own digests rather than its.
    const answer = yield* read;

    if (onWoken !== undefined && Option.isSome(woken.value.heardAt)) {
      yield* onWoken(woken.value.heardAt.value);
    }

    return { ...answer, queries: wokenBy(answer.queries, woken.value.txids) };
  }

  // Note that the look at the hold's end runs untraced, as every look after a hold's first does (`heldUntil`).
  const standing = yield* Effect.withTracerEnabled(looked, false);

  return moved(standing) ? yield* read : standing;
});

/** Where a read's rows stand as the reader's `after` names them: every part's digest, or, for a read held on some of its parts alone (`heldOn`), those parts'. */
function standingDigest<Part extends string>(
  queries: Record<Part, SealedLiveQueryWire>,
  heldOn: readonly Part[] | undefined,
) {
  return heldOn === undefined ? liveDigestOf(queries) : liveDigestOn(queries, heldOn);
}

/**
 * Each part's rows read inline at the poll address (`pollSealer`); where
 * the reader names where they last stood (`after`), held until they move
 * past it (`heldParts`), or, where it is held on some parts alone
 * (`heldOn`), until those move, so a part whose rows the reader's own query
 * narrows, such as the items changed since its `since`, answers no poll
 * that only narrowed it. Where an older reader keeps fewer parts than the
 * read answers (`olderParts`), the poll is answered only where the rows
 * moved past `after` over those parts as well, so a reader that sends
 * their digest is held as one that sends every part's. Unavailable where
 * the rows could not be read.
 */
const sealedParts = /* @__PURE__ */ Effect.fnUntraced(function* <Part extends string>(
  statements: Readonly<Record<Part, LiveStatement>>,
  asked: { readonly [LIVE_POLL.AFTER]?: string },
  topics: readonly SyncTopic[] = NO_TOPICS,
  look: Duration.Duration = LIVE_POLL_HOLD.LOOK,
  heldOn?: readonly Part[],
  olderParts?: readonly Part[],
): Effect.fn.Return<ReadParts<Part>, HostedRefusal, SqlClient.SqlClient> {
  const read = readParts(statements, (sealer) => sealer.seal);
  const after = asked[LIVE_POLL.AFTER];

  if (after === undefined) return yield* read;

  return yield* heldParts(
    readParts(statements, (sealer) => sealer.digest),
    read,
    (standing) =>
      standingDigest(standing.queries, heldOn) !== after &&
      (olderParts === undefined || liveDigestOn(standing.queries, olderParts) !== after),
    topics,
    look,
  );
});

/** Topics named outright, or looked up; unavailable where the lookup fails. */
function topicsNamed(named: LiveTopics) {
  return Effect.isEffect(named) ? hostedStoreOrUnavailable(named) : Effect.succeed(named);
}

/** The topics a bound live read's params name, or that it looks up from them; unavailable where the lookup fails. */
function topicsOf<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
) {
  return topicsNamed(query.topics(params));
}

/**
 * A bound live read's parts (`bindLiveRead`), built from the params
 * its procedure bound once it admitted the caller, and held on a watch of
 * the topics those params name, or that the read looks up from them, which
 * looks again every `look` where nothing wakes it, on every part or on
 * those it is held on alone (`heldOn`), and for an older reader on the
 * parts it keeps (`olderParts`, `sealedParts`). This is how a
 * procedure answers a read Sync wakes; unavailable where its
 * statements can't be built or its topics looked up.
 */
const queryParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: { readonly [LIVE_POLL.AFTER]?: string },
  look: Duration.Duration = LIVE_POLL_HOLD.LOOK,
  heldOn?: readonly PartOf<Read>[],
  olderParts?: readonly PartOf<Read>[],
) {
  const statements = query.statements(params);

  if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  // A read that names no `after` is answered at once, so it needs no topics to wait on.
  const held = asked[LIVE_POLL.AFTER] !== undefined;
  const topics = held ? yield* topicsOf(query, params) : NO_TOPICS;

  return yield* sealedParts(statements.value, asked, topics, look, heldOn, olderParts);
});

/**
 * Whether a cursor read moved for its reader: its cursor no longer stands,
 * so its cursor parts are answered whole, a cursor part stands at a row past
 * it (its digest is not that of no rows, which a look at its digest alone
 * tells as its rows would), or its other parts moved past `after`: past
 * the digest over every part, and past the one over the parts a newer
 * reader keeps (`followedParts`) where it keeps fewer.
 */
function cursorMoved<Part extends string>(
  read: ReadParts<Part>,
  after: string | undefined,
  followedParts: readonly Part[] | undefined,
) {
  const pastCursor = Object.values<SealedLiveQueryWire>(read.queries).some(
    ({ cursor, digest }) =>
      cursor !== undefined && (cursor.past === undefined || digest !== NO_ROWS_DIGEST),
  );

  return (
    pastCursor ||
    (liveDigestOf(read.queries) !== after &&
      (followedParts === undefined || liveDigestOn(read.queries, followedParts) !== after))
  );
}

/**
 * A bound live read's parts in cursor mode (`LIVE_MODE.CURSOR`) for a
 * reader that names where it holds them (`cursor`): where the read stands
 * is read first (`standing`), then its cursor parts past the reader's
 * cursor, or whole where a rewind left it behind, each carrying where it
 * stands and the cursor to read past next, and its other parts whole, as
 * a snapshot's are. Held until any of that moves (`cursorMoved`). A reader
 * that names no cursor, or a read with no cursor parts, is answered as a
 * snapshot is (`liveQueryParts`), which is how a released desktop reads it.
 * Unavailable where its statements can't be built or read. `onWoken` is
 * handed to the hold (`heldParts`), which a snapshot's answer does not take.
 */
const cursorParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: { readonly [LIVE_POLL.AFTER]?: string; readonly [LIVE_POLL.CURSOR]?: string },
  look: Duration.Duration = LIVE_POLL_HOLD.LOOK,
  onWoken?: (heardAt: number) => Effect.Effect<void>,
  followedParts?: readonly PartOf<Read>[],
) {
  const following = query.cursor;
  const cursor = asked[LIVE_POLL.CURSOR];

  if (following === undefined || cursor === undefined) {
    return yield* queryParts(query, params, asked, look);
  }

  const followed: ReadonlySet<string> = new Set(following.parts);

  const polled = (how: PartRead) =>
    Effect.gen(function* () {
      // Note that where it stands is read before its rows, so a write that lands between the two is read again past the next cursor rather than missed.
      const standing = yield* following
        .standing(params)
        .pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE));

      const past = standing.stands(cursor) ? cursor : undefined;
      const statements = query.statements(params, past);

      if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
      const read = yield* readParts(statements.value, how);
      const at = { ...(past === undefined ? undefined : { past }), next: standing.next };

      return {
        ...read,
        // SAFETY: every part is kept, each cursor part with where it stands beside it.
        queries: Object.fromEntries(
          Object.entries<SealedLiveQueryWire>(read.queries).map(([part, sealed]) => [
            part,
            followed.has(part) ? { ...sealed, cursor: at } : sealed,
          ]),
        ) as Record<PartOf<Read>, SealedLiveQueryWire>,
      };
    });

  const read = polled((sealer) => sealer.seal);
  const after = asked[LIVE_POLL.AFTER];

  if (after === undefined) return yield* read;
  const topics = yield* topicsOf(query, params);

  return yield* heldParts(
    polled((sealer) => sealer.digest),
    read,
    (standing) => cursorMoved(standing, after, followedParts),
    topics,
    look,
    onWoken,
  );
});

/**
 * A bound live read's parts, as `queryParts` and `cursorParts` read them,
 * under a span named for the read (`web/live/<name>`). Note that every
 * statement of the read, each look of its hold among them, runs under it,
 * because a look resumes after a wait on no request's span, and each
 * statement Sentry saw then was a trace of its own named for the database.
 */
function liveQueryParts<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: { readonly [LIVE_POLL.AFTER]?: string },
  look?: Duration.Duration,
  heldOn?: readonly PartOf<Read>[],
  olderParts?: readonly PartOf<Read>[],
) {
  return queryParts(query, params, asked, look, heldOn, olderParts).pipe(
    Effect.withSpan(`web/live/${query.name}`),
  );
}

/** A bound live read's parts in cursor mode, under the read's span as `liveQueryParts` runs one. */
function liveCursorParts<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: { readonly [LIVE_POLL.AFTER]?: string; readonly [LIVE_POLL.CURSOR]?: string },
  look?: Duration.Duration,
  onWoken?: (heardAt: number) => Effect.Effect<void>,
  followedParts?: readonly PartOf<Read>[],
) {
  return cursorParts(query, params, asked, look, onWoken, followedParts).pipe(
    Effect.withSpan(`web/live/${query.name}`),
  );
}

/** A sync id a reader holds every row at, as its query spells it; absent where it names none yet, and one of any other shape refused. */
const syncIdOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  sync: string,
): Effect.fn.Return<number | undefined, HostedRefusal> {
  if (sync === "") return undefined;
  const id = Number(sync);

  if (!/^\d{1,16}$/.test(sync) || !Number.isSafeInteger(id)) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return id;
});

/** Where a delta read stands for its reader: the settled id, the log's window past the reader's id up to it, and whether the reader is answered whole. */
interface DeltaStanding {
  readonly settled: number;
  /** Whether a running transaction held the settled id back as it was read (`SyncStanding.behind`). */
  readonly heldBack: boolean;
  readonly window: Effect.Success<ReturnType<typeof readSyncWindow>>;
  readonly whole: boolean;
  /** Why it is answered whole; none where it is answered past its id. */
  readonly because: WholeReason | undefined;
}

/** Why a delta read is answered whole, the first that holds, as `deltaParts` reads them; none where it is answered past the reader's id. */
function wholeBecause(standing: {
  readonly from: number | undefined;
  readonly settled: number;
  readonly floor: number | undefined;
  readonly rows: number;
  readonly admissionMoved: boolean;
  /** Whether a row of a read answered whole on every move (`WHOLE_ON_MOVE`) moved for the reader. */
  readonly moved: boolean;
  readonly firstPageHeld: boolean;
  /** The settled id a read that withholds keys heals its readers at (`WithheldHealedAt`); none for a read that withholds none. */
  readonly withheldHealedAt: number | undefined;
}): WholeReason | undefined {
  if (standing.from === undefined) return WHOLE_REASON.NO_SYNC;

  if (standing.from > standing.settled) return WHOLE_REASON.PAST_SETTLED;

  if (standing.floor !== undefined && standing.from < standing.floor) return WHOLE_REASON.BELOW_LOG;

  if (standing.rows > SYNC_LOG.MOST) return WHOLE_REASON.TOO_FAR_BEHIND;

  if (standing.admissionMoved) return WHOLE_REASON.ADMISSION_MOVED;

  if (standing.moved) return WHOLE_REASON.MOVED;

  if (standing.firstPageHeld) return WHOLE_REASON.FIRST_PAGE_HELD;
  const healedAt = standing.withheldHealedAt;

  // Note that a reader is healed only once the settled id passes the heal, so the id its whole answer names stands at or past it.
  return healedAt !== undefined && standing.from < healedAt && healedAt <= standing.settled
    ? WHOLE_REASON.WITHHELD_HELD
    : undefined;
}

/** Each part as read, carrying where it stands for a reader that follows it by sync id, and, past one, the ids gone from it, the snapshot left out. */
function syncedParts<Part extends string>(
  queries: Record<Part, SealedLiveQueryWire>,
  sync: { readonly past?: string; readonly next: string; readonly heldBack?: true },
  gone: ReadonlyMap<Part, readonly string[]>,
): Record<Part, SealedLiveQueryWire> {
  // SAFETY: every part is kept, each with where it stands beside it.
  return Object.fromEntries(
    Object.entries<SealedLiveQueryWire>(queries).map(([part, sealed]) => {
      if (sync.past === undefined) return [part, { ...sealed, sync }];
      // Note that a delta's rows are read at a snapshot past the settled id, which shows writes past it that no delta carries yet, so a writer confirms by `next` and the txids instead.
      const { snapshot: _snapshot, ...delta } = sealed;
      // SAFETY: the queries are keyed by the read's own parts.
      const ofPart = gone.get(part as Part) ?? [];

      return [part, { ...delta, sync, ...(ofPart.length !== 0 && { gone: ofPart }) }];
    }),
  ) as Record<Part, SealedLiveQueryWire>;
}

/** Each part with no rows, as a read answered whole on every move stands past its reader's id where nothing of its moved: nothing to take and nothing gone. */
function unmovedParts<Part extends string>(parts: readonly Part[]): Effect.Effect<ReadParts<Part>> {
  return Effect.map(Clock.currentTimeMillis, (now) => {
    const none: SealedLiveQueryWire = {
      capability: LIVE_POLL_URL,
      queryFingerprint: LIVE_POLL_URL,
      expiresAt: now,
      rows: [],
    };

    // SAFETY: every part named is answered, and no other.
    return {
      url: LIVE_POLL_URL,
      queries: Object.fromEntries(parts.map((part) => [part, none])) as Record<
        Part,
        SealedLiveQueryWire
      >,
    };
  });
}

/** The keys of a part's rows as read, each under the key its part declares. */
function rowIds(sealed: SealedLiveQueryWire, key: string): ReadonlySet<string> {
  return new Set(
    (sealed.rows ?? []).flatMap((row) => {
      const id = Predicate.isObject(row) ? row[key] : undefined;

      return id === undefined ? [] : [String(id)];
    }),
  );
}

/** A delta read's parts narrowed to what a window moved, and the ids gone from each: its own rows a write the reader's topics reach moved that the narrowed read no longer finds. */
interface DeltaNarrowed<Part extends string> {
  readonly read: ReadParts<Part>;
  readonly gone: ReadonlyMap<Part, readonly string[]>;
}

/** One look of a delta read: where it stands, and its parts narrowed to its window where that held a row and the reader is not answered whole. */
interface DeltaLook<Part extends string> {
  readonly standing: DeltaStanding;
  readonly narrowed: Option.Option<DeltaNarrowed<Part>>;
}

/** Whether a narrowed read carries anything of its reader's: a row of one of its parts, or an id gone from one. */
function carriesAny<Part extends string>({ read, gone }: DeltaNarrowed<Part>): boolean {
  return (
    Object.values<SealedLiveQueryWire>(read.queries).some(({ rows }) => (rows ?? []).length > 0) ||
    [...gone.values()].some((ids) => ids.length > 0)
  );
}

/** A delta read's parts narrowed to what the window's rows moved, with the ids gone from each; unavailable where its statements can't be built or read. */
const narrowedParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  delta: NonNullable<BoundLiveRead<Read>["delta"]>,
  params: LiveReadParams<Read>,
  rows: DeltaStanding["window"]["rows"],
): Effect.fn.Return<DeltaNarrowed<PartOf<Read>>, HostedRefusal, SqlClient.SqlClient> {
  const statements = delta.statements(params, syncMovedOf(rows));

  if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const read = yield* readParts(statements.value, (sealer) => sealer.rows);
  const withheld = delta.withheld?.(params, syncMovedOf(rows));
  const gone = new Map<PartOf<Read>, readonly string[]>();

  for (const [part, keys] of ownMovedKeys(delta.own, rows)) {
    const found = rowIds(read.queries[part], delta.own.get(part)?.key ?? "");
    const missed = [...keys].filter((key) => !found.has(key));
    const kept = missed.length === 0 ? new Set() : yield* withheldKeys(withheld?.[part]);
    gone.set(part, missed.filter((key) => !kept.has(key)).toSorted());
  }

  return { read, gone };
});

/** The keys a delta read's statement withholds from its reader (`withheld`): none where the part names none; unavailable where it can't be built or read. */
const withheldKeys = /* @__PURE__ */ Effect.fnUntraced(function* (
  statement: Option.Option<LiveStatement> | undefined,
): Effect.fn.Return<ReadonlySet<string>, HostedRefusal, SqlClient.SqlClient> {
  if (statement === undefined) return new Set<string>();

  if (Option.isNone(statement)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* sql
    .unsafe<{ readonly id: string }>(statement.value.sql, [...statement.value.params])
    .pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE));

  return new Set(rows.map((row) => String(row.id)));
});

/** Whether what a window moved took the reader's admission to a delta read's rows away where no `whole` table names it (`lost`): a row its statement finds; never for a read that binds none or a window that moved nothing. */
const admissionLost = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  delta: NonNullable<BoundLiveRead<Read>["delta"]>,
  params: LiveReadParams<Read>,
  rows: DeltaStanding["window"]["rows"],
): Effect.fn.Return<boolean, HostedRefusal, SqlClient.SqlClient> {
  if (delta.lost === undefined || rows.length === 0) return false;

  return (yield* withheldKeys(delta.lost(params, syncMovedOf(rows)))).size > 0;
});

/**
 * A bound live read's parts in delta mode (`delta`), for a reader that
 * names the sync id it holds every row at. Each look reads the settled id
 * (`syncStanding`) and then the log's window from the reader's id up to it
 * (`readSyncWindow`), the rows the read's topics reach or that it takes
 * whatever they name, and where the window holds a row, the read's parts
 * narrowed to what it moved (`narrowedParts`). The read is held, looking
 * every second and on a watch of its topics, until a look finds a row of
 * the reader's or one gone. Note that a look that finds the window empty
 * reads the log alone, so it is cheap at a second, and that a wake can come
 * before the settled id passes its write, which the next look then carries.
 *
 * Note too that a window that moved nothing of the reader's, one empty or
 * one of another account's messages taken whatever they name, is held past
 * rather than answered: the next look reads the log on from that window's
 * settled id, so the reader is never answered no rows only to ask again, and
 * no window is read twice. That holds every delta: every write below that id
 * ended before the look, so a later write that moves a row of the reader's
 * stands at or past it, in a window still to be read.
 *
 * It is answered whole, each part with the settled id to ask past next, to
 * a reader that names no id, whose id is below the oldest the log kept or
 * past the settled one, that is more than `SYNC_LOG.MOST` rows behind, or
 * whose admission to the rows moved (a `whole` table's row naming its
 * account, or a row its `lost` statement finds), or that may hold the
 * first page of a read that binds pages for its whole answer
 * (`FirstPagesHealedAt`) or a row its read withholds from it since
 * (`WithheldHealedAt`), in pages where it is `paged` and the read binds
 * them (`pagedParts`). Otherwise each part is its statement narrowed to what moved,
 * with the reader's id it was read past and the id to read past next, the
 * ids of its own rows a write the reader's topics reach moved that the
 * narrowed read no longer finds (`gone`), and the txids of the writes its
 * topics reach in every window held past and the one answered. At the
 * hold's end it looks once more and answers that look, its parts empty
 * where nothing of the reader's moved. Unavailable where its statements
 * can't be built or the log read.
 */
const deltaParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  sync: string,
  paged: boolean,
  client: string,
) {
  const delta = query.delta;

  if (delta === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  const past = yield* syncIdOf(sync);
  const topics = yield* topicsOf(query, params);
  const reached = delta.reach === undefined ? topics : yield* topicsNamed(delta.reach(params));
  const accounts = new Set(reached.flatMap(([kind, id]) => (kind === TOPIC.ACCOUNT ? [id] : [])));
  const whole = new Set(delta.whole.map((table) => table.name));
  // Note that a read a build took the first page of for its whole answer is answered whole once, so the parents past that page come back to it.
  const healedAt = yield* FirstPagesHealedAt;
  const firstPageHeld = past !== undefined && delta.page !== undefined && past < healedAt;
  // Note that a read that withholds keys is answered whole once to a reader that may hold a row it withholds since.
  const withheldHealedAt = delta.withheld === undefined ? undefined : yield* WithheldHealedAt;
  /** The id the log is read past: the reader's, then the settled id of each window held past. */
  let from = past;
  /** The txids of the windows held past, which the answer carries, since it is read past them too. */
  const passed = new Set<string>();

  const looked: Effect.Effect<DeltaStanding, HostedRefusal, DatabaseServices> = Effect.gen(
    function* () {
      const { settled, behind, window } = yield* hostedStoreOrUnavailable(
        Effect.gen(function* () {
          const standing = yield* syncStanding();

          const window = yield* readSyncWindow({
            past: from ?? standing.settled,
            settled: standing.settled,
            tables: query.reads.map((table) => table.name),
            anyTopic: delta.anyTopic.map((table) => table.name),
            topics: reached,
          });

          return { ...standing, window };
        }),
      );

      const admissionMoved =
        window.rows.some(
          (row) =>
            row.reached &&
            whole.has(row.table) &&
            row.topics.some(([kind, id]) => kind === TOPIC.ACCOUNT && accounts.has(id)),
        ) || (yield* admissionLost(delta, params, window.rows));

      const because = wholeBecause({
        from,
        settled,
        floor: window.floor,
        rows: window.rows.length,
        admissionMoved,
        moved: delta.wholeOnMove && window.rows.some((row) => row.reached),
        firstPageHeld,
        withheldHealedAt,
      });

      return { settled, heldBack: behind > 0, window, whole: because !== undefined, because };
    },
  );

  const look: Effect.Effect<DeltaLook<PartOf<Read>>, HostedRefusal, DatabaseServices> = Effect.gen(
    function* () {
      const standing = yield* looked;

      if (standing.whole) return { standing, narrowed: Option.none() };

      // Note that a read answered whole on every move is never narrowed: a window holding a row of its reader's answers it whole, and one holding none is held past.
      const narrowed =
        standing.window.rows.length === 0 || delta.wholeOnMove
          ? Option.none()
          : Option.some(yield* narrowedParts<Read>(delta, params, standing.window.rows));

      if (!Option.exists(narrowed, carriesAny)) {
        from = standing.settled;

        for (const txid of standing.window.txids) passed.add(txid);
      }

      return { standing, narrowed };
    },
  );

  const moved = ({ standing, narrowed }: DeltaLook<PartOf<Read>>) =>
    standing.whole || Option.exists(narrowed, carriesAny);

  const held =
    past === undefined
      ? Option.none()
      : yield* heldUntil(look, moved, topics, LIVE_POLL_HOLD.WATCHED_LOOK, LIVE_POLL_HOLD.HOLD);

  // Note that the look at a hold's end runs untraced, as every look after a hold's first does (`heldUntil`), and a read that held nothing looks once, traced.
  const { standing, narrowed } = Option.isSome(held)
    ? held.value.read
    : yield* past === undefined ? look : Effect.withTracerEnabled(look, false);

  if (standing.because !== undefined) {
    yield* Effect.annotateCurrentSpan({
      [LIVE_ANSWER_ATTRIBUTE.WHOLE_BECAUSE]: standing.because,
      [LIVE_ANSWER_ATTRIBUTE.CLIENT]: client,
      [LIVE_ANSWER_ATTRIBUTE.HELD]: past !== undefined,
    });
  }

  const next = String(standing.settled);
  // Note that an answer says whether a running transaction held its settled id back, because a reader takes an id that stands still as a stall only then, not when nothing was written.
  const heldBack = standing.heldBack ? ({ heldBack: true } as const) : undefined;

  if (standing.whole && paged && delta.page !== undefined) {
    return yield* pagedParts(delta.page, params, standing.settled, undefined);
  }

  if (standing.whole) {
    const statements = query.statements(params);

    if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
    const read = yield* readParts(statements.value, (sealer) => sealer.rows);

    return { ...read, queries: syncedParts(read.queries, { next, ...heldBack }, new Map()) };
  }

  const { read, gone } = Option.isSome(narrowed)
    ? narrowed.value
    : delta.wholeOnMove
      ? {
          read: yield* unmovedParts<PartOf<Read>>(EffectRecord.keys(query.declaration.parts)),
          gone: new Map<PartOf<Read>, readonly string[]>(),
        }
      : yield* narrowedParts<Read>(delta, params, standing.window.rows);

  const queries = syncedParts(read.queries, { past: String(past), next, ...heldBack }, gone);

  return {
    ...read,
    queries: wokenBy(queries, [...new Set([...passed, ...standing.window.txids])]),
  };
});

/** The snapshot, as Postgres spells one (`xmin:xmax:xip,…`), that shows every transaction below `at` and none at or past it. */
function atSnapshot(at: number): string {
  return `${at}:${at}:`;
}

/**
 * One page of a delta read's whole answer (`./live-pages.ts`): the parents
 * past `after`, or the first where it names none, and every part read
 * through the read's statements narrowed to them, each part with the
 * settled id `at` read before the first page and the page after it where
 * more stand. Note that a page carries no snapshot it was read at,
 * because a write that snapshot shows may have moved a row of a page read
 * before it: the last page carries instead the one snapshot every write
 * below `at` shows and none at or past it (`atSnapshot`), which is what the
 * reader holds once it is joined on, so a write before the first page is
 * confirmed then. Unavailable where its statements can't be built or read.
 */
const pagedParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  page: NonNullable<NonNullable<BoundLiveRead<Read>["delta"]>["page"]>,
  params: LiveReadParams<Read>,
  at: number,
  after: readonly string[] | undefined,
) {
  const parents = yield* pageParents(page, params, at, after);
  const statements = page.statements(params, { keys: parents.keys, first: after === undefined });

  if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const read = yield* readParts(statements.value, (sealer) => sealer.rows);

  const sync = {
    next: String(at),
    ...Option.match(parents.next, { onNone: () => undefined, onSome: (word) => ({ page: word }) }),
  };

  const held = Option.isNone(parents.next) ? { snapshot: atSnapshot(at) } : undefined;

  // SAFETY: every part is kept, each with where it stands beside it.
  const queries = Object.fromEntries(
    Object.entries<SealedLiveQueryWire>(read.queries).map(([part, sealed]) => {
      const { snapshot: _snapshot, ...rows } = sealed;

      return [part, { ...rows, sync, ...held }];
    }),
  ) as Record<PartOf<Read>, SealedLiveQueryWire>;

  return { ...read, queries };
});

/**
 * A bound live read's parts in delta mode, under the read's span as
 * `liveQueryParts` runs one: the page a reader names (`page`), or past its
 * sync id, a whole answer in pages where it named the first
 * (`LIVE_FIRST_PAGE`), and in one answer where it named none.
 */
const liveDeltaParts = /* @__PURE__ */ Effect.fnUntraced(
  function* <Read extends AnyLiveRead>(
    query: BoundLiveRead<Read>,
    params: LiveReadParams<Read>,
    asked: { readonly sync: string | undefined; readonly page: string | undefined },
    client: string,
  ) {
    const page = query.delta?.page;

    // Note that only a reader that named a page is answered one, so a build that never follows them, whatever version it sends, is answered whole in one answer.
    if (asked.page === undefined || asked.page === LIVE_FIRST_PAGE) {
      const paged = asked.page === LIVE_FIRST_PAGE;

      return yield* deltaParts(query, params, asked.sync ?? "", paged, client);
    }

    if (page === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    const token = yield* pageTokenOf(asked.page);

    return yield* pagedParts(page, params, token.at, token.after);
  },
  (effect, query) => Effect.withSpan(effect, `web/live/${query.name}`),
);

/**
 * The caller, where they are the account the read names; refused as signed
 * out otherwise, with the same 401 as no session, so a read or a held poll
 * from a page left open under another account's session reads nothing of
 * theirs.
 */
const sameUser = (input: { readonly [LIVE_USER_QUERY]?: string | undefined }, userId: string) =>
  input[LIVE_USER_QUERY] === userId ? Effect.void : Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);

/** The client a whole answer is said to have gone to where the request names no build of its own, as a development tab's does. */
const UNNAMED_CLIENT = "unnamed";

/**
 * The parts of a bound read as its mode answers them (`LIVE_MODE`): a
 * snapshot's sealed (`liveQueryParts`), held on the parts it names
 * (`heldOn`) and for a reader that keeps fewer (`olderParts`); a cursor
 * read's past the reader's cursor where it names one (`liveCursorParts`);
 * and a delta read's past the reader's sync id where it names one, or the
 * page it names (`liveDeltaParts`), each answered as a snapshot's
 * otherwise; a whole answer in pages to a reader that names the first
 * (`LIVE_FIRST_PAGE`).
 */
function boundParts<Read extends AnyLiveRead>(
  read: BoundLiveRead<Read>,
  bound: LiveReadParams<Read>,
  asked: Readonly<Record<string, string | undefined>>,
  request: Request,
) {
  const { heldOn, olderParts } = read.declaration;
  // SAFETY: a declaration names its held and older parts among its own (`LiveReadDeclaration`).
  const held = heldOn as readonly PartOf<Read>[] | undefined;
  // SAFETY: a declaration names its held and older parts among its own (`LiveReadDeclaration`).
  const older = olderParts as readonly PartOf<Read>[] | undefined;
  const sync = asked[LIVE_POLL.SYNC];
  // Note that a read whose whole answer comes in no pages takes `page` as its own param, as a task's comments name the page they are on, so only one that binds pages reads it as a page.
  const page = read.delta?.page === undefined ? undefined : asked[LIVE_POLL.PAGE];

  const client = presentedClient(request.headers)?.platform ?? UNNAMED_CLIENT;

  if (read.delta !== undefined && (sync !== undefined || page !== undefined)) {
    return liveDeltaParts(read, bound, { sync, page }, client);
  }

  if (read.cursor !== undefined) {
    return liveCursorParts(read, bound, asked, read.look, read.woken, older);
  }

  const parts = liveQueryParts(read, bound, asked, read.look, held, older);

  if (read.delta === undefined) return parts;

  // Note that a read followed by sync id asked with none is read whole as a snapshot, as a host asks around a stalled sync id, so its span says so beside the delta path's whole answers, and how far the settled id stood behind, which tells a stall a long transaction held from one nothing did.
  return Effect.flatMap(
    Effect.option(Effect.tapError(syncStanding(), logStoreFailure)),
    (standing) =>
      Effect.annotateSpans(parts, {
        [LIVE_ANSWER_ATTRIBUTE.WHOLE_BECAUSE]: WHOLE_REASON.ASKED_WITHOUT_SYNC,
        [LIVE_ANSWER_ATTRIBUTE.CLIENT]: client,
        [LIVE_ANSWER_ATTRIBUTE.HELD]: asked[LIVE_POLL.AFTER] !== undefined,
        ...Option.match(standing, {
          onNone: () => undefined,
          onSome: ({ behind }) => ({ [LIVE_ANSWER_ATTRIBUTE.SETTLED_BEHIND]: behind }),
        }),
      }),
  );
}

/**
 * Every bound read's handler (`live-read-binding.ts`): each param the
 * reader's account (`LIVE_PARAM.USER`) refused as signed out unless it is
 * the caller's, then bound to the caller; each text the query names bound
 * as it is; each id it names read as one (`pathUuid`), not found where it
 * spells none, and an optional one bound empty where it names none; the
 * params the binding serves bound, handed the query as asked and the
 * request too, whose headers name the build asking; the
 * caller admitted as the binding asks; the parts sealed as its mode answers
 * them (`boundParts`), and measured where the binding measures them; and
 * the fields beside them read.
 */
function answerBoundRead<Read extends AnyLiveRead>(read: BoundLiveRead<Read>) {
  const answered = Effect.fnUntraced(function* (
    input: LiveReadInput<Read>,
    context: { readonly userId: string; readonly request: Request },
  ) {
    // SAFETY: a read's query names each of its params and its mode's fields under their own keys, as text.
    const asked = input as Readonly<Record<string, string | undefined>>;
    const params: Record<string, string> = {};

    for (const [key, param] of Object.entries(read.declaration.params)) {
      if (param === LIVE_PARAM.USER) {
        yield* sameUser({ [LIVE_USER_QUERY]: asked[key] }, context.userId);
        params[key] = context.userId;
      } else if (param === LIVE_PARAM.ID) {
        params[key] = yield* pathUuid(asked[key] ?? "");
      } else if (param === LIVE_PARAM.OPTIONAL_ID) {
        const named = asked[key];
        params[key] = named === undefined ? "" : yield* pathUuid(named);
      } else if (param !== LIVE_PARAM.SERVED) {
        params[key] = asked[key] ?? "";
      }
    }

    // SAFETY: every param the query names is bound above, and the binding serves the rest (`bindLiveRead` holds it to).
    const served =
      read.serve === undefined
        ? undefined
        : yield* read.serve(params as never, asked, context.request);

    // SAFETY: every param the declaration names is bound above or served, and no other.
    const bound = { ...params, ...served } as LiveReadParams<Read>;

    if (read.admit !== undefined) yield* read.admit(bound, asked);
    const sealed = yield* boundParts(read, bound, asked, context.request);

    if (read.answered !== undefined) yield* read.answered(sealed.queries);

    const beside =
      read.beside === undefined
        ? undefined
        : yield* read.beside({ request: context.request, params: bound });

    // SAFETY: the sealed parts are the declaration's, and the fields beside them its `beside`, as its answer names them.
    return { ...sealed, ...beside } as LiveReadAnswer<Read>;
  });

  return function* ({
    input,
    context,
  }: {
    readonly input: LiveReadInput<Read>;
    readonly context: { readonly userId: string; readonly request: Request };
  }) {
    return yield* answered(input, context);
  };
}

/** The live reads, each to a signed-in caller who is the account it names. */
export function liveProcedures(
  seams: LiveProcedureSeams,
): ContractedRouter<HostedContract["live"], HostedProcedureContext> {
  const signedIn = hosted.live.use(heldReadMiddleware).use(accountMiddleware(seams.resolveUserId));
  const answerWorkspaces = answerBoundRead(workspacesRead);

  return {
    inbox: signedIn.inbox.effect(answerBoundRead(accountInboxRead)),
    inboxItems: signedIn.inboxItems.effect(answerBoundRead(inboxItemsRead)),
    inboxOlder: signedIn.inboxOlder.effect(answerBoundRead(inboxOlderRead)),
    inboxSearch: signedIn.inboxSearch.effect(answerBoundRead(inboxSearchRead)),
    inboxThread: signedIn.inboxThread.effect(answerBoundRead(inboxThreadRead)),
    tasks: signedIn.tasks.effect(answerBoundRead(tasksRead)),
    taskRows: signedIn.taskRows.effect(answerBoundRead(taskRowsRead)),
    taskSearch: signedIn.taskSearch.effect(answerBoundRead(taskSearchRead)),
    taskPage: signedIn.taskPage.effect(answerBoundRead(taskPageRead)),
    taskRelations: signedIn.taskRelations.effect(answerBoundRead(taskRelationsRead)),
    personPage: signedIn.personPage.effect(answerBoundRead(personPageRead)),
    automations: signedIn.automations.effect(answerBoundRead(automationsRead)),
    automationWorkspaceRuns: signedIn.automationWorkspaceRuns.effect(
      answerBoundRead(automationWorkspaceRunsRead),
    ),
    automationRuns: signedIn.automationRuns.effect(answerBoundRead(automationRunsRead)),
    taskRecord: signedIn.taskRecord.effect(answerBoundRead(taskRecordRead)),
    taskPages: signedIn.taskPages.effect(answerBoundRead(taskPagesRead)),
    agentPages: signedIn.agentPages.effect(answerBoundRead(agentPagesRead)),
    agentOrigin: signedIn.agentOrigin.effect(answerBoundRead(agentOriginRead)),
    taskHistory: signedIn.taskHistory.effect(answerBoundRead(taskHistoryRead)),
    taskComments: signedIn.taskComments.effect(answerBoundRead(taskCommentsRead)),
    managerChat: signedIn.managerChat.effect(answerBoundRead(managerChatRead)),
    managerChatThread: signedIn.managerChatThread.effect(answerBoundRead(managerChatThreadRead)),
    managerThreads: signedIn.managerThreads.effect(answerBoundRead(managerThreadsRead)),
    agentFollowers: signedIn.agentFollowers.effect(answerBoundRead(agentFollowersRead)),
    taskBrowserTabs: signedIn.taskBrowserTabs.effect(answerBoundRead(taskBrowserTabsRead)),
    agentBrowserTabs: signedIn.agentBrowserTabs.effect(answerBoundRead(agentBrowserTabsRead)),
    macCommands: signedIn.macCommands.effect(answerBoundRead(machineCommandsRead)),
    agentTranscript: signedIn.agentTranscript.effect(answerBoundRead(agentTranscriptRead)),
    taskInbox: signedIn.taskInbox.effect(answerBoundRead(taskInboxRead)),
    agentInbox: signedIn.agentInbox.effect(answerBoundRead(agentInboxRead)),
    sidebar: signedIn.sidebar.effect(answerBoundRead(sidebarRead)),

    workspaces: signedIn.workspaces.effect(function* (asked) {
      yield* sameUser(asked.input, asked.context.userId);
      // Note that this read is the only one a client makes of the account's workspaces, so it makes the first.
      yield* pluginWriteOrUnavailable(
        ensurePersonalWorkspace(asked.context.userId, seams.workspaces),
      );
      // Note that it makes the member's Chief of Staff where none stands yet past the answer, as a client opens, since one waits for setup (`chief-of-staff.ts`).
      yield* afterResponse(
        "Chiefs of Staff as the workspaces are read",
        chiefsOfStaffEnsured(asked.context.userId),
      );

      return yield* answerWorkspaces(asked);
    }),

    workspaceMembers: signedIn.workspaceMembers.effect(answerBoundRead(workspaceMembersRead)),

    workspaceInvitations: signedIn.workspaceInvitations.effect(
      answerBoundRead(workspaceInvitationsRead),
    ),

    hosts: signedIn.hosts.effect(answerBoundRead(hostsRead)),
    machines: signedIn.machines.effect(answerBoundRead(machinesRead)),
    machineAsks: signedIn.machineAsks.effect(answerBoundRead(machineAsksRead)),
    viewChoices: signedIn.viewChoices.effect(answerBoundRead(viewChoicesRead)),
    workspaceMemories: signedIn.workspaceMemories.effect(answerBoundRead(workspaceMemoriesRead)),
    installedSkills: signedIn.installedSkills.effect(answerBoundRead(installedSkillsRead)),

    workspaceIntegrations: signedIn.workspaceIntegrations.effect(
      answerBoundRead(workspaceIntegrationsRead),
    ),

    workspaceSandboxMoved: signedIn.workspaceSandboxMoved.effect(
      answerBoundRead(workspaceSandboxMovedRead),
    ),

    workspaceEnvironment: signedIn.workspaceEnvironment.effect(
      answerBoundRead(workspaceEnvironmentRead),
    ),

    pullRequestChapters: signedIn.pullRequestChapters.effect(
      answerBoundRead(pullRequestChaptersRead),
    ),
    repositoryPullRequestChapters: signedIn.repositoryPullRequestChapters.effect(
      answerBoundRead(repositoryPullRequestChaptersRead),
    ),
    repositoryPullRequestMoved: signedIn.repositoryPullRequestMoved.effect(
      answerBoundRead(repositoryPullRequestMovedRead),
    ),
    integrationStatuses: signedIn.integrationStatuses.effect(
      answerBoundRead(integrationStatusesRead),
    ),

    accountPreferences: signedIn.accountPreferences.effect(answerBoundRead(accountPreferencesRead)),
  };
}
