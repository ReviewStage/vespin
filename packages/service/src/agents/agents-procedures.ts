/**
 * agents-procedures.ts -- a coding agent as the desktop lists, starts, reads, changes, and stops it, its changes, its review options, and its shells, on the hosted oRPC router.
 *
 * Every procedure resolves the caller before it reads its input, and every
 * row it touches is one of a workspace the caller's account is a member
 * of: a task or an agent of any other workspace answers exactly as one
 * that names nothing, and an id that is no UUID names nothing too
 * (`agent-reach.ts`). What each answers is said of it in
 * `agents-app.ts`'s header, the group these moved from, and of the
 * shells below.
 *
 * A Start (`POST /api/tasks/{id}/agents`) takes the one path a start takes
 * (`coder-host/start.ts`), reaching the agent's sessions for the account
 * the request resolved to (`coder-host/runtime-sessions.ts`), and answers
 * 201 for the agent it made or 200 for the one a retry under the same key
 * made before; a blank one hands the agent nothing. A Start from an agent
 * (`POST /api/agents/{id}/agents`) takes the same path in the place that
 * agent stands in, its task,
 * and answers alike. The calls into an agent
 * (`GET /api/agents/{id}/calls`) are read as a task's are, by the agent. A change
 * (`PATCH /api/agents/{id}`) names one of a title, an archive, a pin, a
 * read mark, the MCP servers switched off, or a model and effort, and answers the agent as
 * it then stands. A delete (`DELETE /api/agents/{id}`) takes the agent for
 * good by the task delete's own steps, for any member who reaches it. A
 * warm call (`POST /api/agents/{id}/warm`) says a cloud agent is on screen
 * and answers at once, its runner launched past the answer where none runs.
 *
 * The shells (`/api/agents/{id}/terminals`) are the agent's Terminal tab's:
 * listed, started, named, and ended in its sandbox, and the sandbox resumed
 * on the developer's click: its Resume, or a shell or run action started in
 * it, which resumes a stopped sandbox first (`startedWaking`); a list never
 * wakes a stopped sandbox, and an archived agent's shells are gone. Nothing here reads or writes a byte of what a shell
 * printed: a list is each shell's name, foreground command, and folder,
 * read from tmux in the sandbox (`terminal/`).
 */

import { randomUUID } from "node:crypto";
import type { ContractedRouter } from "@orpc/server";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  markAgentRead,
  markAgentSeen,
  markAgentUnread,
} from "@repo/database/models/agent-chat-reads";
import { readAgentRepositories } from "@repo/database/models/agent-repositories";
import {
  type Agent,
  type AgentCommitted,
  type AgentLine,
  hasRepository,
  listAgentLines,
  listWorkspaceAgentLines,
  nativeRouteOfReached,
  readVisibleAgentWorkspace,
  updateAgentTargetDevice,
} from "@repo/database/models/agent-store";
import { devicesNamed } from "@repo/database/models/device-store";
import {
  type ManagerChatMessage,
  readManagerChatMessage,
  readManagerChatThread,
} from "@repo/database/models/manager-chat-messages";
import { readTaskWorkspace } from "@repo/database/models/task-store";
import {
  clearThreadReminder,
  markThreadRead,
  markThreadSeen,
  markThreadUnread,
  remindThread,
} from "@repo/database/models/thread-reads";
import { isWorkspaceMember, readAccountNames } from "@repo/database/models/workspace-store";
import { storeWriter } from "@repo/database/models/writer";
import { THREAD_KIND } from "@repo/database/thread-read-vocabulary";
import { PERMISSION_MODE_APPLIES } from "@repo/features/agent-approval-wire";
import { runtimeChoiceRefusal } from "@repo/features/agent-runtime-models";
import {
  AGENT_ARCHIVER,
  AGENT_BOUNDS,
  AGENT_KIND,
  AGENT_LIST_ARCHIVED,
  AGENT_MACHINE,
  type AgentPullRequest,
  type AgentReadRequest,
  type AgentSummary,
  type AgentThreadRemindAnswer,
} from "@repo/features/agent-wire";
import { AGENT_START_STATUS, type HostedContract } from "@repo/features/contract";
import { READ_MARK, unreadThroughOf } from "@repo/features/read-mark";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import type { Sandbox } from "@repo/sandbox";
import { Clock, Effect, type Layer, Option, Result } from "effect";
import type { HttpClient } from "effect/http";
import { HostedEnvironment } from "../environment.js";
import { recordServerEventIn, SERVER_AGENT_TOOL, SERVER_EVENT } from "../events/server-events.js";
import { namedReviewOptions } from "../github/github-people.js";
import { pullRequestReviewOptions } from "../github/pull-requests.js";
import { afterResponse } from "../http/after-response.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import {
  accountMiddleware,
  type HostedProcedureContext,
  hosted,
  writeReceiptMiddleware,
} from "../orpc/base.js";
import type { ModelChoiceRefused } from "../providers/model-catalog.js";
import { archivedAgent, changedAgent } from "./agent-change.js";
import {
  clearedAgentById,
  deletedAgent,
  resumedAgentSandbox,
  rewoundAgentById,
  warmedAgent,
} from "./agent-lifecycle.js";
import { admitsPlanWriter, controlsAgent, reachedAgentById } from "./agent-reach.js";
import { agentSandboxName } from "./agent-sandbox-open.js";
import { askedPullRequest, githubReadRefusal, pullRequestNumberOf } from "./asked-pull-request.js";
import { queueAtTouch } from "./coder-host/agent-queue.js";
import { answeredApproval } from "./coder-host/approval-answer.js";
import { retryBoot } from "./coder-host/boot.js";
import { startManager } from "./coder-host/manager-start.js";
import { harnessTakesMode } from "./coder-host/permission-mode.js";
import {
  agentPullRequestReach,
  instancePublishedCache,
  type PublishedReach,
} from "./coder-host/published.js";
import { productionSummaryModel, type SummaryModelOf } from "./coder-host/replay-summary.js";
import { sandboxLetGo, workspaceEnvironmentOf } from "./coder-host/runner-sessions.js";
import { routedSessions } from "./coder-host/runtime-sessions.js";
import {
  acceptedAgentChoice,
  placeOfAgent,
  requestedChoice,
  startRequestedAgent,
} from "./coder-host/start.js";
import {
  agentPage,
  agentSummary,
  pageAccounts,
  summaryAccounts,
  summaryDevices,
} from "./coder-host/status.js";
import { continuedByOf, standingsOf, stoppedAgent, summaryOf } from "./coder-host/stop.js";
import {
  harnessOfModel,
  harnessSwitchOn,
  pendingSwitchLetGo,
  switchedAgent,
} from "./coder-host/switch.js";
import { startedFromBefore } from "./coder-host/takeover.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import { turnChangesOf } from "./coder-host/turn-changes.js";
import { pullRequestChangesRead } from "./pull-request-changes.js";
import { pressReplyButton, readReplyButtonView } from "./reply-buttons/press.js";
import { ranRunAction, stoppedRunAction } from "./run-actions.js";
import {
  keptSandboxTerminals,
  recordedTerminalEnded,
  recordedTerminalOpened,
} from "./sandbox-use.js";
import type { SandboxDeleteReach } from "./session-sandboxes.js";
import type { TypedTurn } from "./sessions/agent-sessions.js";
import { AgentSandbox } from "./terminal/agent-sandbox.js";
import {
  listedShells,
  reachedAgentSession,
  sandboxOrUpstream,
  shellRefusal,
  startedWaking,
} from "./terminal/sandbox-reach.js";
import { listedPage } from "./workspace-agents.js";
import { defaultMachineChoices, runOnMacStanding } from "./workspace-tools.js";

export interface AgentsProcedureSeams extends PublishedReach, SandboxDeleteReach {
  resolveUserId: UserIdResolver;
  /** The agent's sandbox as the shells reach it: Vercel's in production, a script's in a test. */
  readonly sandbox: Layer.Layer<
    AgentSandbox,
    never,
    HttpClient.HttpClient | DatabaseServices | Sandbox
  >;
  /** The model a Start from another agent summarizes the steps it cannot keep on; the deployment's own (`coder-host/replay-summary.ts`) where none is named. */
  summaryModel?: SummaryModelOf;
}

/** A choice the catalog refused is an invalid request, on the wire. */
const choiceOrInvalid = <A, E, R>(
  effect: Effect.Effect<A, E | ModelChoiceRefused, R>,
): Effect.Effect<A, E | HostedRefusal, R> =>
  Effect.catchTag(effect, "ModelChoiceRefused", () => Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST));

/** Whether a list read asks for the archived agents too; a build from before archiving never does. */
function listsArchived(archived: string | undefined): boolean {
  return archived === AGENT_LIST_ARCHIVED.INCLUDE;
}

/** The agents listed, each read as its line, with its status, who it names, and what continued it, as the lists answer them. */
const listedSummaries = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agents: readonly AgentLine[],
): Effect.fn.Return<{ agents: AgentSummary[] }, HostedRefusal, DatabaseServices> {
  const standing = yield* standingsOf(
    agents.map((agent) => agent.conversationId),
    agents,
  );

  const names = yield* hostedStoreOrUnavailable(readAccountNames(agents.flatMap(summaryAccounts)));

  const continuedBy = yield* continuedByOf(
    userId,
    agents.map((agent) => agent.id),
  );

  const macs = yield* hostedStoreOrUnavailable(devicesNamed(summaryDevices(agents)));
  const now = yield* Clock.currentTimeMillis;

  return {
    agents: agents.map((agent) =>
      agentSummary(agent, standing(agent.conversationId), now, names, continuedBy(agent.id), macs),
    ),
  };
});

/**
 * An agent as a write left it, answered with the transaction the write
 * committed in where it changed a row, as Neon's mutations guide says, so a
 * desktop following the task list waits for it to arrive before it
 * confirms the write.
 */
const committedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  changed: Option.Option<AgentCommitted>,
): Effect.fn.Return<{ agent: AgentSummary; txid?: string }, HostedRefusal, DatabaseServices> {
  if (Option.isNone(changed)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const agent = yield* summaryOf(userId, changed.value.agent);
  const { txid } = changed.value;

  return txid === undefined ? { agent } : { agent, txid };
});

/**
 * The asking member's own mark of a Manager's chat moved as `readMark` asks,
 * and the write's transaction id. A look reads it through now, never back,
 * opening the chat taking a mark by hand back and leaving it leaving one
 * standing; Mark unread (`unreadFrom`) moves it back to just before the
 * message it names, as the member reaches the chat, and marks it unread by
 * hand, refused as not found where they reach no such message; a mark by
 * hand naming none moves nothing.
 */
const movedChatMark = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  request: AgentReadRequest,
): Effect.fn.Return<string | undefined, HostedRefusal, DatabaseServices> {
  if (request.readMark !== READ_MARK.UNREAD) {
    const now = new Date(yield* Clock.currentTimeMillis);
    const look = request.readMark === READ_MARK.READ ? markAgentRead : markAgentSeen;

    return yield* hostedStoreOrUnavailable(look(userId, agentId, now));
  }

  if (request.unreadFrom === undefined) return undefined;

  const message = yield* hostedStoreOrUnavailable(
    readManagerChatMessage(userId, agentId, request.unreadFrom),
  );

  if (Option.isNone(message)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const through = new Date(unreadThroughOf(message.value.createdAt.getTime()));

  return yield* hostedStoreOrUnavailable(markAgentUnread(userId, agentId, through));
});

/** A thread of a Manager's chat, by its root message's id, as the reader's marks of it are keyed. */
const managerThread = (agentId: string, threadId: string) => ({
  agentId,
  kind: THREAD_KIND.MANAGER_CHAT,
  threadId,
});

/** A thread of the Manager's chat as the member reaches it, its root then its replies, oldest first, or refused as not found where the id names no root. */
const reachedThread = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  root: string,
): Effect.fn.Return<readonly ManagerChatMessage[], HostedRefusal, DatabaseServices> {
  const messages = yield* hostedStoreOrUnavailable(readManagerChatThread(userId, agentId, root));

  if (messages.length === 0) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return messages;
});

/**
 * The asking member's own mark of one thread of a Manager's chat moved as
 * `readMark` asks, and the write's transaction id, by the whole chat's rule
 * (`movedChatMark`): a look reads it through now, never back, and Mark
 * unread moves it back to just before the message it names, which must be
 * the thread's root or one of its replies. The chat's own mark and its
 * other threads' are left as they stand. A thread the member reaches no
 * root of is refused as not found.
 */
const movedThreadMark = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  root: string,
  request: AgentReadRequest,
): Effect.fn.Return<string | undefined, HostedRefusal, DatabaseServices> {
  const thread = managerThread(agentId, root);

  if (request.readMark !== READ_MARK.UNREAD) {
    // Note that a look reads the root alone, since it is sent on every open and leave of the thread.
    const opened = yield* hostedStoreOrUnavailable(readManagerChatMessage(userId, agentId, root));

    if (Option.isNone(opened) || opened.value.threadRoot !== null) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }

    const now = new Date(yield* Clock.currentTimeMillis);
    const look = request.readMark === READ_MARK.READ ? markThreadRead : markThreadSeen;

    return yield* hostedStoreOrUnavailable(look(userId, thread, now));
  }

  const { unreadFrom } = request;
  const messages = yield* reachedThread(userId, agentId, root);

  if (unreadFrom === undefined) return undefined;
  const message = messages.find((each) => each.id === unreadFrom);

  if (message === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const through = new Date(unreadThroughOf(message.createdAt.getTime()));

  return yield* hostedStoreOrUnavailable(markThreadUnread(userId, thread, through));
});

/**
 * The asking member's own reminder on one thread of a Manager's chat set
 * for `until`, over the thread's newest message as it stands now, so a
 * message after it ends the reminder, as an Inbox item's change does; or
 * cleared where `until` is null. It stands on the message `messageId`
 * names, the thread's root or one of its replies, or on the thread as a
 * whole where none is named, and the member's one reminder on the thread
 * moves to wherever it is set last. Whether the thread is read is left
 * alone. A thread the member reaches no root of, or a message not of it,
 * is refused as not found.
 */
const remindedThread = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  root: string,
  until: number | null,
  messageId: string | null,
): Effect.fn.Return<AgentThreadRemindAnswer, HostedRefusal, DatabaseServices> {
  const messages = yield* reachedThread(userId, agentId, root);
  const thread = managerThread(agentId, root);

  if (messageId !== null && !messages.some((each) => each.id === messageId)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const txid =
    until === null
      ? yield* hostedStoreOrUnavailable(clearThreadReminder(userId, thread))
      : yield* hostedStoreOrUnavailable(
          remindThread(
            userId,
            thread,
            new Date(until),
            new Date(Math.max(...messages.map((each) => each.createdAt.getTime()))),
            messageId,
          ),
        );

  return { thread: root, remindAt: until, ...(txid === undefined ? undefined : { txid }) };
});

/** The session alone of the agent the path names, as `reachedAgentSession` reads it. */
const reachedSession = (userId: string, id: string) =>
  Effect.map(reachedAgentSession(userId, id), ({ sessionId }) => sessionId);

/**
 * The changes of the pull request asked about of an agent (`askedPullRequest`),
 * read on a token minted for the agent's repository on its task's workspace
 * installation (`pullRequestChangesRead`); none where it names no pull request
 * yet. The `changes` procedure reads them, and so does the member MCP server's
 * `read_pull_request`.
 */
export const agentChangesOf = (
  userId: string,
  agent: Agent,
  pullRequest: AgentPullRequest | null,
) =>
  Effect.gen(function* () {
    if (pullRequest === null || !hasRepository(agent)) return { pullRequest: null };

    const changes = yield* githubReadRefusal(
      Effect.gen(function* () {
        const { bearer } = yield* agentPullRequestReach(userId, agent);

        return yield* pullRequestChangesRead(bearer, agent, pullRequest);
      }),
    );

    return { pullRequest: changes };
  });

/**
 * The agents resource: every procedure to a signed-in caller, a body read
 * under its own cap. Note that it answers as the hosted router takes it,
 * because its inferred type is past the length declarations will hold.
 */
export function agentsProcedures(
  seams: AgentsProcedureSeams,
): ContractedRouter<HostedContract["agents"], HostedProcedureContext> {
  const writer = storeWriter({ tools: CODER_TOOL_SET });
  // The kept published answers, shared with the pull request procedures where the router hands them, so a change there lets go of what `changes` read.
  const published = seams.published ?? instancePublishedCache();
  const signedIn = hosted.agents.use(accountMiddleware(seams.resolveUserId));

  const inSandbox = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.provide(effect, seams.sandbox);

  const summaryModelOf = Effect.map(
    HostedEnvironment,
    (environment): SummaryModelOf =>
      seams.summaryModel ??
      ((owner, chosen, effort) =>
        productionSummaryModel(owner, chosen, effort).pipe(
          Effect.provideService(HostedEnvironment, environment),
        )),
  );

  // A Start answers 201 for the agent it made, 200 for the one a retry under its key made before.
  const startAnswer = (started: {
    readonly agent: AgentSummary;
    readonly created: boolean;
    readonly txid?: string;
  }) => ({
    status: started.created ? AGENT_START_STATUS.CREATED : AGENT_START_STATUS.STARTED_BEFORE,
    body: {
      agent: started.agent,
      ...(started.txid === undefined ? undefined : { txid: started.txid }),
    },
  });

  // Whose Mac the agent's `run_on_mac` runs on, whether it would run there now, and the machines its default may be set to.
  const workspaceToolsOf = (userId: string, agentId: string) =>
    Effect.gen(function* () {
      const { agent, target } = yield* reachedAgentById(userId, agentId);
      // A member who reaches the agent but not its task reads it as not found, since its transcript is the task's to show.
      const visible = yield* hostedStoreOrUnavailable(readVisibleAgentWorkspace(userId, agent.id));

      if (Option.isNone(visible)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const runOnMac = yield* hostedStoreOrUnavailable(runOnMacStanding(agent, target));

      if (runOnMac === undefined) return {};

      return { runOnMac, machines: yield* hostedStoreOrUnavailable(defaultMachineChoices(target)) };
    });

  return {
    /**
     * A workspace's agents, on any task, newest started first,
     * the archived ones left out unless `archived=include` asks, narrowed to
     * one repository where the query names one and to agents whose title or
     * task's name holds the query's words where it names some, as the plan
     * list answers them, a page at a time from the query's `offset` with the
     * next page's offset where more stand, as the agent tools' list pages
     * (`workspace-agents.ts`); a workspace the account is not in is not
     * found, as a plan is.
     */
    listOfWorkspace: signedIn.listOfWorkspace.effect(function* ({ input, context }) {
      const workspaceId = input.workspaceId ?? "";
      const { repository } = input;
      const words = input.words?.trim();

      if (
        workspaceId === "" ||
        repository === "" ||
        words === "" ||
        (words?.length ?? 0) > AGENT_BOUNDS.MAX_SEARCH_CHARS
      ) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const member = yield* hostedStoreOrUnavailable(
        isWorkspaceMember(context.userId, workspaceId),
      );

      if (!member) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const offset = input.offset ?? 0;

      const listed = yield* hostedStoreOrUnavailable(
        listWorkspaceAgentLines(context.userId, workspaceId, {
          ...(repository === undefined ? undefined : { repository }),
          ...(words === undefined ? undefined : { words }),
          includeArchived: listsArchived(input.archived),
          offset,
          // One past the bound tells whether a next page stands.
          limit: AGENT_BOUNDS.MAX_WORKSPACE_AGENTS + 1,
        }),
      );

      const { page, nextOffset } = listedPage(listed, offset, AGENT_BOUNDS.MAX_WORKSPACE_AGENTS);
      const summaries = yield* listedSummaries(context.userId, page);

      return nextOffset === null ? summaries : { ...summaries, nextOffset };
    }),
    /** The task's agents with their status. */
    listOfTask: signedIn.listOfTask.effect(function* ({ input, context }) {
      const taskId = yield* pathUuid(input.id);
      const workspace = yield* hostedStoreOrUnavailable(readTaskWorkspace(context.userId, taskId));

      if (Option.isNone(workspace)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      const agents = yield* hostedStoreOrUnavailable(
        listAgentLines(context.userId, taskId, {
          includeArchived: listsArchived(input.archived),
        }),
      );

      return yield* listedSummaries(context.userId, agents);
    }),
    /**
     * An agent started on the task, or the one a retry under the same key
     * already started, on the one start path (`coder-host/start.ts`),
     * reaching the agent's sessions as the developer.
     */
    start: signedIn.start.effect(function* ({ input, context }) {
      const taskId = yield* pathUuid(input.params.id);

      const started = yield* startRequestedAgent(
        routedSessions<TypedTurn>(context.userId),
        context.userId,
        { taskId },
        input.body,
        yield* summaryModelOf,
      );

      return startAnswer(started);
    }),
    /** A Manager made in the workspace the body names, as its creator (`coder-host/manager-start.ts`). */
    createManager: signedIn.createManager.effect(function* ({ input, context }) {
      const started = yield* startManager(
        routedSessions<TypedTurn>(context.userId),
        context.userId,
        input,
      );

      return startAnswer(started);
    }),
    /**
     * An agent started from the one the path names, which the body's `from`
     * must name too, in that agent's own place: its task, or its workspace
     * and repository where it has none, on the one start path, so the reach,
     * the key, and the replay are a task's Start's. A source the account does
     * not reach is not found, as one of another task is.
     */
    startFrom: signedIn.startFrom.effect(function* ({ input, context }) {
      const sourceId = yield* pathUuid(input.params.id);

      if (input.body.from?.agentId !== sourceId) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      // A choice is read first, so a request refused for it is refused on a retry too.
      yield* requestedChoice(input.body);

      // A retry is answered with the agent its key made before the source is read, which may be gone since.
      const made = yield* startedFromBefore(
        context.userId,
        input.body.idempotencyKey,
        {
          agentId: sourceId,
          ...(input.body.from.messageId === undefined
            ? undefined
            : { messageId: input.body.from.messageId }),
        },
        undefined,
      );

      if (Option.isSome(made)) {
        return startAnswer({ agent: yield* summaryOf(context.userId, made.value), created: false });
      }

      const { agent: source } = yield* reachedAgentById(context.userId, sourceId);

      const started = yield* startRequestedAgent(
        routedSessions<TypedTurn>(context.userId),
        context.userId,
        placeOfAgent(source),
        input.body,
        yield* summaryModelOf,
      );

      return startAnswer(started);
    }),
    /** One button in the agent's reply as the window draws it. */
    readButton: signedIn.readButton.effect(function* ({ input, context }) {
      return yield* readReplyButtonView(context.userId, input.id, input.button);
    }),
    /** One suggestion in the agent's reply sent from its draft as the member, run once (`reply-buttons/press.ts`). */
    pressButton: signedIn.pressButton.effect(function* ({ input, context }) {
      return yield* pressReplyButton(
        writer,
        context.userId,
        input.params.id,
        input.params.button,
        input.body,
        yield* summaryModelOf,
      );
    }),
    /** The agent as its own page. */
    read: signedIn.read.effect(function* ({ input, context }) {
      const { userId, agent } = yield* reachedAgentById(context.userId, input.id);

      // An open of the agent hands on, past its answer, the queue a hand-off cut off left claimed, once
      // its claim lapsed. Note that it settles no turn: a turn past its deadline is the minute sweep's to
      // reap (`coder-host/reconcile.ts`), never a read's.
      yield* afterResponse(
        "an agent queue's hand-on at an open",
        queueAtTouch(routedSessions, agent),
      );
      const standing = yield* standingsOf([agent.conversationId], [agent]);
      const names = yield* hostedStoreOrUnavailable(readAccountNames(pageAccounts(agent)));
      const continuedBy = yield* continuedByOf(userId, [agent.id]);
      const macs = yield* hostedStoreOrUnavailable(devicesNamed(summaryDevices([agent])));

      // Note that they are read as the reader, who reached the agent above, since its starter may have left the workspace.
      const repositories = yield* hostedStoreOrUnavailable(readAgentRepositories(userId, agent.id));

      const now = yield* Clock.currentTimeMillis;

      return {
        agent: agentPage(
          agent,
          standing(agent.conversationId),
          now,
          names,
          continuedBy(agent.id),
          macs,
          repositories.map((each) => each.repository),
        ),
      };
    }),
    /**
     * The agent changed for what follows, answered as it then stands. A
     * title renames it, written whole, or cleared where it is empty, so the
     * tab falls back to the model's name. `archived` archives the agent,
     * stopping a turn still running first as a Stop does, or brings it back.
     * A member's Chief of Staff keeps its name and is never archived, either
     * refused as invalid (`isChiefOfStaff`).
     * `pinned` pins it for the asking member alone, or unpins it.
     * `readMark` reads a Manager's chat through now for the asking member
     * alone (`markAgentRead`), which a look at its page sends; a mark by
     * hand moves their mark back to just before the message it names
     * (`unreadFrom`), as Mark unread does, and changes nothing naming none;
     * naming a thread of the chat (`thread`) moves their mark of that thread
     * alone (`movedThreadMark`), the chat's and its other threads' left as
     * they stand.
     * `disabledServers` replaces the list of MCP servers switched off for
     * it, which its next turn reads as it starts, set only by its starter,
     * whose own accounts its servers are. A model and effort, and the
     * standard context window where it is chosen, change what its next step
     * runs on, checked against the catalog as a Start checks its own; a body
     * naming no window puts it back on the model's whole one, and the
     * account's default is untouched. An agent on a provider's own harness
     * takes only what its runtime runs (`agent-runtime-models.ts`), refused
     * as invalid otherwise, and a runner of it that runs is handed the change
     * as a `model` line at once (`runnerChoiceApplied`). A permission mode,
     * set only by a member who controls the agent and one that asks only on
     * Claude Code, reaches it from its next turn, which the answer says.
     * A face, a Manager's alone and refused as invalid for a coder, is
     * drawn wherever the Manager is from the write on, worn by another
     * Manager of the workspace or not. Instructions, a Manager's alone and
     * refused as invalid for a coder, are written whole, cleared where empty,
     * and read by its next turn; any member who reaches it may write them,
     * which a Chief of Staff's reach holds to its member alone, but only its
     * starter where it runs on its starter's Mac or token (`controlsAgent`).
     */
    change: signedIn.change.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      const { userId, agent } = yield* reachedAgentById(context.userId, input.params.id);
      const { body } = input;

      // A member's Chief of Staff keeps its name.
      if ("title" in body && isChiefOfStaff(agent)) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      if ("title" in body) {
        return yield* committedAgent(
          userId,
          yield* hostedStoreOrUnavailable(changedAgent(userId, agent, { title: body.title })),
        );
      }

      if ("archived" in body) {
        const why = body.reason === undefined ? undefined : { reason: body.reason };

        return yield* committedAgent(
          userId,
          yield* archivedAgent(seams, writer, userId, agent, body.archived, {
            by: AGENT_ARCHIVER.MEMBER,
            userId,
            ...why,
          }),
        );
      }

      if ("pinned" in body) {
        const { pinned, position } = body;

        return yield* committedAgent(
          userId,
          yield* hostedStoreOrUnavailable(changedAgent(userId, agent, { pinned, position })),
        );
      }

      if ("readMark" in body) {
        const txid =
          body.thread === undefined
            ? yield* movedChatMark(userId, agent.id, body)
            : yield* movedThreadMark(userId, agent.id, body.thread, body);

        const marked = yield* summaryOf(userId, agent);

        return txid === undefined ? { agent: marked } : { agent: marked, txid };
      }

      if ("disabledServers" in body) {
        const { disabledServers } = body;

        // Note that a teammate never switches the starter's own accounts on for the agent.
        if (agent.userId !== userId) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);

        return yield* committedAgent(
          userId,
          yield* hostedStoreOrUnavailable(changedAgent(userId, agent, { disabledServers })),
        );
      }

      if ("face" in body) {
        // Note that only a Manager wears a face, so a coder asked for one is refused rather than not found.
        if (agent.kind !== AGENT_KIND.MANAGER) {
          return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
        }

        const { face } = body;

        return yield* committedAgent(
          userId,
          yield* hostedStoreOrUnavailable(changedAgent(userId, agent, { face })),
        );
      }

      if ("instructions" in body) {
        // Note that only a Manager keeps instructions, so a coder asked for them is refused rather than not found.
        if (agent.kind !== AGENT_KIND.MANAGER) {
          return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
        }

        // Note that instructions are words the Manager acts on, so one on its starter's Mac or token takes them from its starter alone, as a message.
        if (!controlsAgent(userId, agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);

        const { instructions } = body;

        return yield* committedAgent(
          userId,
          yield* hostedStoreOrUnavailable(changedAgent(userId, agent, { instructions })),
        );
      }

      if ("permissionMode" in body) {
        const { permissionMode } = body;

        // Only who steers the agent sets how its calls are asked, and only a harness that asks takes a mode that does.
        if (!controlsAgent(userId, agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);

        const route = Option.getOrUndefined(
          yield* hostedStoreOrUnavailable(nativeRouteOfReached(agent.conversationId)),
        );

        if (!harnessTakesMode(route?.runtime, permissionMode)) {
          return yield* Effect.fail(HOSTED_REFUSAL.PERMISSION_MODE_REFUSED);
        }

        const changed = yield* committedAgent(
          userId,
          yield* hostedStoreOrUnavailable(changedAgent(userId, agent, { permissionMode })),
        );

        return { ...changed, permissionModeApplies: PERMISSION_MODE_APPLIES.NEXT_TURN };
      }

      const route = Option.getOrUndefined(
        yield* hostedStoreOrUnavailable(nativeRouteOfReached(agent.conversationId)),
      );

      if (runtimeChoiceRefusal(route?.runtime, body, route?.payer) !== undefined) {
        // Another provider's model moves the agent to that provider's harness where its workspace has the
        // switch on (`coder-host/switch.ts`), if that harness takes the choice; refused as always otherwise.
        const to = harnessOfModel(body.model);

        const switching =
          route !== undefined &&
          to !== undefined &&
          to !== route.runtime &&
          runtimeChoiceRefusal(to, body) === undefined &&
          (yield* hostedStoreOrUnavailable(harnessSwitchOn(agent, to)));

        if (!switching) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
        const choice = yield* choiceOrInvalid(acceptedAgentChoice(userId, body));
        const switched = yield* switchedAgent(userId, agent, choice, yield* summaryModelOf);

        return { agent: yield* summaryOf(userId, switched) };
      }

      const choice = yield* choiceOrInvalid(acceptedAgentChoice(userId, body));
      const changed = yield* hostedStoreOrUnavailable(changedAgent(userId, agent, { choice }));

      // A model of the harness the agent runs on lets go of a switch that waited on its turn, read off the route already read.
      if (route?.switchPending === true) yield* hostedStoreOrUnavailable(pendingSwitchLetGo(agent));

      return yield* committedAgent(userId, changed);
    }),
    /** The asking member's own reminder on one thread of a Manager's chat set or cleared (`remindedThread`), as an Inbox item's is. */
    remindThread: signedIn.remindThread.use(writeReceiptMiddleware).effect(function* ({
      input,
      context,
    }) {
      const { userId, agent } = yield* reachedAgentById(context.userId, input.params.id);

      return yield* remindedThread(
        userId,
        agent.id,
        input.params.thread,
        input.body.until,
        input.body.messageId ?? null,
      );
    }),
    /** The agent deleted for good (`agent-lifecycle.ts`), stopped for good first, by any member who reaches it. */
    delete: signedIn.delete.effect(function* ({ input, context }) {
      return yield* deletedAgent(writer, context.userId, input.id);
    }),
    /** One ask the agent's runner holds answered by a member who controls it, written to the runner and settled (`approval-answer.ts`). */
    answerApproval: signedIn.answerApproval.effect(function* ({ input, context }) {
      const { userId, agent } = yield* reachedAgentById(context.userId, input.params.id);

      return yield* answeredApproval(userId, agent, input.params.approval, input.body);
    }),
    /** The agent stopped: the harness's cancel of the turn under way, then the row's stamp; an agent with no turn running is answered as it stands. */
    stop: signedIn.stop.effect(function* ({ input, context }) {
      const { userId, agent } = yield* reachedAgentById(context.userId, input.id);
      yield* stoppedAgent(writer, userId, agent);

      return { agent: yield* summaryOf(userId, agent) };
    }),
    /** The agent's failed first launch booted again (`coder-host/boot.ts`), answered as it then stands. */
    boot: signedIn.boot.effect(function* ({ input, context }) {
      const { userId, agent } = yield* reachedAgentById(context.userId, input.id);
      yield* retryBoot(userId, agent);

      return { agent: yield* summaryOf(userId, agent) };
    }),
    /** The agent whose chat is shown kept warm and its sandbox held, or its chat's hold let go as it is hidden (`agent-lifecycle.ts`): answered at once, its runner launched past the answer where none runs. */
    warm: signedIn.warm.effect(function* ({ input, context }) {
      const { id, chat, holder } = input;
      yield* warmedAgent(
        context.userId,
        id,
        chat === undefined || holder === undefined ? undefined : { chat, holder },
      );

      return { warm: true as const };
    }),
    /** The agent's harness started on a fresh session in the same agent (`agent-lifecycle.ts`), answered as it then stands. */
    clear: signedIn.clear.effect(function* ({ input, context }) {
      return { agent: yield* clearedAgentById(writer, context.userId, input.id) };
    }),
    /**
     * Refused for every agent, since an agent no longer moves in place: Move
     * agents was removed, and a released build that still offers it says its
     * own "could not be moved" on this refusal. The procedure stands until the
     * floor passes every such build.
     */
    move: signedIn.move.effect(function* () {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
    }),
    /** The agent taken back to just before one of the developer's lines (`agent-lifecycle.ts`), answered as it then stands. */
    rewind: signedIn.rewind.effect(function* ({ input, context }) {
      return {
        agent: yield* inSandbox(
          rewoundAgentById(
            context.userId,
            input.params.id,
            input.body.messageId,
            input.body.restoreFiles === true,
          ),
        ),
      };
    }),
    /** The files one of the agent's turns changed, as git tells them apart on its machine (`coder-host/turn-changes.ts`). */
    turnChanges: signedIn.turnChanges.effect(function* ({ input, context }) {
      const { agent } = yield* reachedAgentById(context.userId, input.id);

      return yield* inSandbox(turnChangesOf(context.userId, agent, input.messageId));
    }),
    /**
     * The agent's changes: the files of the pull request its kept published
     * answer names, or the one of its repository the query numbers, who it
     * names (`github-people.ts`), and the commits its changed files are read
     * whole at (`readCommits`), read from GitHub afresh on a token minted for the
     * agent's repository on its task's workspace installation, with who its
     * row says it writes as; none where it names no pull request yet.
     */
    changes: signedIn.changes.effect(function* ({ input, context }) {
      const { userId, agent } = yield* reachedAgentById(context.userId, input.id);
      const number = yield* pullRequestNumberOf(input.number === undefined ? [] : [input.number]);
      const pullRequest = yield* askedPullRequest(yield* published, userId, agent, number);

      return yield* agentChangesOf(userId, agent, pullRequest);
    }),
    /**
     * What the reviewer and label pickers offer, of the agent's repository
     * rather than its pull request, on a token minted for it: its labels, its
     * assignable users named against the workspace's members, and the teams
     * that reach it.
     */
    reviewOptions: signedIn.reviewOptions.effect(function* ({ input, context }) {
      const { userId, agent } = yield* reachedAgentById(context.userId, input.id);

      // An agent with no repository has none to offer reviewers or labels of.
      if (!hasRepository(agent)) return yield* Effect.fail(HOSTED_REFUSAL.REPOSITORY_NOT_REACHABLE);

      return yield* githubReadRefusal(
        Effect.gen(function* () {
          const { bearer } = yield* agentPullRequestReach(userId, agent);

          return yield* namedReviewOptions(
            agent,
            yield* pullRequestReviewOptions(bearer, agent.repository),
          );
        }),
      );
    }),
    /** Which of our own tools the agent is offered, and whether its `run_on_mac` would run now. */
    workspaceTools: signedIn.workspaceTools.effect(function* ({ input, context }) {
      return yield* workspaceToolsOf(context.userId, input.id);
    }),
    /**
     * The agent's default machine set, where its terminal commands and
     * computer use go when a call names none, by a member who may message it,
     * and only to a machine of someone who lets the task's agents use theirs
     * (`defaultMachineChoices`), online or not; answering its tools as they
     * then stand.
     */
    setDefaultMachine: signedIn.setDefaultMachine.effect(function* ({ input, context }) {
      const { userId, agent, target } = yield* reachedAgentById(context.userId, input.params.id);

      if (!controlsAgent(userId, agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
      yield* admitsPlanWriter(userId, agent);
      const { machineId } = input.body;
      const choices = yield* hostedStoreOrUnavailable(defaultMachineChoices(target));

      if (!choices.some((machine) => machine.id === machineId)) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
      }

      yield* hostedStoreOrUnavailable(updateAgentTargetDevice(userId, agent.id, machineId));

      return yield* workspaceToolsOf(userId, agent.id);
    }),
    /** The agent's sandbox resumed from its snapshot (`agent-lifecycle.ts`), on the developer's click, answering where it stands after. */
    sandboxResume: signedIn.sandboxResume.effect(function* ({ input, context }) {
      return { sandbox: yield* inSandbox(resumedAgentSandbox(context.userId, input.id)) };
    }),
    /** The agent's shells and where its sandbox stands. */
    terminals: signedIn.terminals.effect(function* ({ input, context }) {
      const sessionId = yield* reachedSession(context.userId, input.id);
      const listedAt = yield* Clock.currentTimeMillis;
      const listed = yield* inSandbox(listedShells(sessionId));

      // Note that a shell that ended inside the sandbox, or with its run, holds it no longer; one opened since the list began stands.
      if (sessionId !== undefined)
        yield* keptSandboxTerminals(
          agentSandboxName(sessionId),
          listed.terminals.map((terminal) => terminal.id),
          listedAt,
        );

      return listed;
    }),
    /** A shell started in the agent's sandbox, under an id the service mints, the sandbox resumed first where it stopped. */
    openTerminal: signedIn.openTerminal.effect(function* ({ input, context }) {
      const { sessionId, agent } = yield* reachedAgentSession(context.userId, input.params.id);

      if (sessionId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
      const { title } = input.body;

      const sandboxName = agentSandboxName(sessionId);
      const terminalId = randomUUID();

      // Note that the tab holds the sandbox before its shell starts, so a stop as a turn ends never takes the sandbox from under it.
      yield* recordedTerminalOpened(sandboxName, terminalId);

      // Note that the shell starts with the workspace's variables, as a run action and the agent's own commands do, and without them where they could not be read, as the relay's does, rather than not at all.
      const environment = yield* workspaceEnvironmentOf(agent, AGENT_MACHINE.VERCEL).pipe(
        Effect.catch(() =>
          Effect.as(Effect.logWarning("a terminal's variables were not read"), {}),
        ),
      );

      const opened = yield* inSandbox(
        Effect.gen(function* () {
          const sandbox = yield* AgentSandbox;

          const started = yield* sandboxOrUpstream(
            startedWaking(sessionId, sandbox.start(sessionId, terminalId, title, environment)),
          );

          // Note that a refused start started nothing, so it lets go; one the sandbox did not answer may have started, so a later list's prune decides.
          if (Result.isFailure(started)) {
            yield* recordedTerminalEnded(sandboxName, terminalId);

            return yield* Effect.fail(shellRefusal(started.failure));
          }

          // Note that the hold is written again once the shell stands, so a list that read before it started, and pruned it, never leaves it unheld.
          yield* recordedTerminalOpened(sandboxName, terminalId);

          return { terminal: started.success };
        }),
      );

      yield* recordServerEventIn(
        SERVER_EVENT.AGENT_TOOL_OPEN,
        context.userId,
        readVisibleAgentWorkspace(context.userId, input.params.id),
        { tool: SERVER_AGENT_TOOL.TERMINAL },
      );

      return opened;
    }),
    /** One shell named anew, answering the shells as they stand after. */
    renameTerminal: signedIn.renameTerminal.effect(function* ({ input, context }) {
      const terminalId = yield* pathUuid(input.params.terminal);
      const sessionId = yield* reachedSession(context.userId, input.params.id);

      if (sessionId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const { title } = input.body;

      return yield* inSandbox(
        Effect.gen(function* () {
          const sandbox = yield* AgentSandbox;
          const renamed = yield* sandboxOrUpstream(sandbox.rename(sessionId, terminalId, title));

          if (Result.isFailure(renamed)) return yield* Effect.fail(shellRefusal(renamed.failure));

          return yield* listedShells(sessionId);
        }),
      );
    }),
    /**
     * One of the agent's repository's run actions run in its sandbox
     * (`run-actions.ts`), with the workspace's variables, answering its
     * shell; the press is the only thing that runs one, and a stopped
     * sandbox is resumed first.
     */
    runAction: signedIn.runAction.effect(function* ({ input, context }) {
      const actionId = yield* pathUuid(input.action);

      return yield* inSandbox(ranRunAction(context.userId, input.id, actionId));
    }),
    /** One run action stopped, TERM then KILL where it outlives the grace (`agent-sandbox.ts`), answering the shells as they stand after. */
    stopRunAction: signedIn.stopRunAction.effect(function* ({ input, context }) {
      const actionId = yield* pathUuid(input.action);

      return yield* inSandbox(stoppedRunAction(context.userId, input.id, actionId));
    }),
    /** One shell ended, answering the shells as they stand after. */
    endTerminal: signedIn.endTerminal.effect(function* ({ input, context }) {
      const terminalId = yield* pathUuid(input.terminal);
      const sessionId = yield* reachedSession(context.userId, input.id);

      if (sessionId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return yield* inSandbox(
        Effect.gen(function* () {
          const sandbox = yield* AgentSandbox;
          const killed = yield* sandboxOrUpstream(sandbox.kill(sessionId, terminalId));
          // Note that a shell the sandbox no longer has holds it no longer either.
          yield* recordedTerminalEnded(agentSandboxName(sessionId), terminalId);

          if (Result.isFailure(killed)) return yield* Effect.fail(shellRefusal(killed.failure));
          const listed = yield* listedShells(sessionId);
          // Note that the tab may have been the sandbox's last hold, with no turn running.
          yield* sandboxLetGo(sessionId);

          return listed;
        }),
      );
    }),
  };
}
