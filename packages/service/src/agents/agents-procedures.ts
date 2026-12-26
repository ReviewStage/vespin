import { randomUUID } from "node:crypto";
import type { ContractedRouter } from "@orpc/server";
import type { DatabaseServices } from "@repo/database/core/query";
import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import {
  markAgentRead,
  markAgentSeen,
  markAgentUnread,
} from "@repo/database/models/agent-chat-reads";
import { besideOwn, readAgentRepositories } from "@repo/database/models/agent-repositories";
import {
  type Agent,
  type AgentCommitted,
  type AgentLine,
  ARCHIVED_AGENTS,
  hasRepository,
  listAgentLines,
  listWorkspaceAgentLines,
  managerInstructionsOf,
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
  markThreadDone,
  markThreadRead,
  markThreadSeen,
  markThreadUnread,
} from "@repo/database/models/thread-reads";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { withWriteReceipt } from "@repo/database/models/write-receipts";
import { type StoreWriter, storeWriter } from "@repo/database/models/writer";
import { organization } from "@repo/database/schemas/auth";
import { THREAD_KIND } from "@repo/database/thread-read-vocabulary";
import { PERMISSION_MODE_APPLIES } from "@repo/features/agent-approval-wire";
import {
  AGENT_ARCHIVER,
  AGENT_BOUNDS,
  AGENT_KIND,
  AGENT_LIST_ARCHIVED,
  AGENT_LIST_KIND,
  AGENT_MACHINE,
  type AgentPullRequest,
  type AgentReadRequest,
  type AgentSummary,
  type AgentThreadDoneAnswer,
  type AgentThreadRemindAnswer,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { AGENT_START_STATUS, type HostedContract } from "@repo/features/contract";
import { READ_MARK, unreadThroughOf } from "@repo/features/read-mark";
import { PROPOSAL_SETUP_KEY } from "@repo/features/setup-proposal-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { failureKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import { and, eq, or } from "drizzle-orm";
import { Clock, Effect, type Layer, Option, Result } from "effect";
import type { HttpClient } from "effect/http";
import { apiKeyLookupOf } from "../accounts/own-api-key.js";
import { workspaceAs } from "../accounts/workspace-access.js";
import { HostedEnvironment } from "../environment.js";
import { recordServerEventIn, SERVER_AGENT_TOOL, SERVER_EVENT } from "../events/server-events.js";
import { FAN_OUT } from "../fan-out.js";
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
import { settleProposalAsk } from "../inbox/setup-asks.js";
import {
  clearThreadReminders,
  messageInThread,
  remindThreadMessage,
  type ThreadMessages,
} from "../later/later-reminders.js";
import {
  accountMiddleware,
  type HostedProcedureContext,
  hosted,
  writeReceiptMiddleware,
} from "../orpc/base.js";
import type { ModelChoiceRefused } from "../providers/model-catalog.js";
import { refreshLiveActivitiesAfterResponse } from "../push/live-activities.js";
import { pushedManagerSlackApp } from "../slack/slack-manager-app-procedures.js";
import { agentChoiceWritten, archivedAgent, changedAgent, hostedChange } from "./agent-change.js";
import {
  clearedAgentById,
  deletedAgent,
  resumedAgentSandbox,
  rewoundAgentById,
  warmedAgent,
} from "./agent-lifecycle.js";
import { reachedAgentById } from "./agent-reach.js";
import { withRecordedSandbox } from "./agent-sandbox-open.js";
import { resetAgentSandboxById } from "./agent-sandbox-reset.js";
import { askedPullRequest, githubReadRefusal, pullRequestNumberOf } from "./asked-pull-request.js";
import { queueAtTouch } from "./coder-host/agent-queue.js";
import { answeredApproval } from "./coder-host/approval-answer.js";
import { retryBoot } from "./coder-host/boot.js";
import { ownsOf } from "./coder-host/manager-match.js";
import { startManager } from "./coder-host/manager-start.js";
import { harnessTakesMode } from "./coder-host/permission-mode.js";
import { agentPullRequestReach, repositoryPullRequestReach } from "./coder-host/published.js";
import { productionSummaryModel, type SummaryModelOf } from "./coder-host/replay-summary.js";
import { sandboxLetGo } from "./coder-host/runner-sessions.js";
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
import { startedFromBefore } from "./coder-host/takeover.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import { pullRequestChangesRead } from "./pull-request-changes.js";
import { ranRunAction, runActionOutput, stoppedRunAction } from "./run-actions.js";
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
  reachedShellSession,
  sandboxOrUpstream,
  shellRefusal,
  startedWaking,
} from "./terminal/sandbox-reach.js";
import { listedPage } from "./workspace-agents.js";
import { agentEnvironmentOf } from "./workspace-environment.js";
import { defaultMachineChoices, runOnMacStanding } from "./workspace-tools.js";

export interface AgentsProcedureSeams extends SandboxDeleteReach {
  resolveUserId: UserIdResolver;
  readonly sandbox: Layer.Layer<
    AgentSandbox,
    never,
    HttpClient.HttpClient | DatabaseServices | HostedEnvironment | SandboxRegistry
  >;
  summaryModel?: SummaryModelOf;
}

const choiceOrInvalid = <A, E, R>(
  effect: Effect.Effect<A, E | ModelChoiceRefused, R>,
): Effect.Effect<A, E | HostedRefusal, R> =>
  Effect.catchTag(effect, "ModelChoiceRefused", () => Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST));

function listsArchived(archived: string | undefined): boolean {
  return archived === AGENT_LIST_ARCHIVED.INCLUDE;
}

function pullRequestAsked(input: {
  readonly pullRequestRepository?: string;
  readonly pullRequestNumber?: number;
}): Option.Option<{ readonly repository: string; readonly number: number } | undefined> {
  const { pullRequestRepository: repository, pullRequestNumber: number } = input;

  if (repository === undefined && number === undefined) return Option.some(undefined);

  if (repository === undefined || repository === "" || number === undefined) return Option.none();

  return Option.some({ repository, number });
}

const listedSummaries = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  agents: readonly AgentLine[],
): Effect.fn.Return<{ agents: AgentSummary[] }, HostedRefusal, DatabaseServices> {
  const standing = yield* standingsOf(
    agents.map((agent) => agent.conversationId),
    agents,
  );

  const names = yield* hostedStoreOrUnavailable(readAccountNames(agents.flatMap(summaryAccounts)));

  const continuedBy = yield* continuedByOf(
    db,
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

function managerSlackAppPushed(
  userId: string,
  changed: Option.Option<AgentCommitted>,
  previousTitle: string | null,
  request: Request,
) {
  const agent = Option.getOrUndefined(changed)?.agent;

  if (agent?.kind !== AGENT_KIND.MANAGER) return Effect.void;

  return afterResponse(
    "a Manager's Slack app push",
    pushedManagerSlackApp(userId, agent, previousTitle, new URL(request.url).origin),
  );
}

const committedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  changed: Option.Option<AgentCommitted>,
): Effect.fn.Return<{ agent: AgentSummary; txid?: string }, HostedRefusal, DatabaseServices> {
  if (Option.isNone(changed)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const agent = yield* summaryOf(db, changed.value.agent);
  const { txid } = changed.value;

  return txid === undefined ? { agent } : { agent, txid };
});

const movedChatMark = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  request: AgentReadRequest,
): Effect.fn.Return<string | undefined, HostedRefusal, DatabaseServices> {
  if (request.readMark !== READ_MARK.UNREAD) {
    const now = new Date(yield* Clock.currentTimeMillis);
    const look = request.readMark === READ_MARK.READ ? markAgentRead : markAgentSeen;

    return yield* hostedStoreOrUnavailable(withWriteReceipt(look(userId, agentId, now)));
  }

  if (request.unreadFrom === undefined) return undefined;

  const message = yield* hostedStoreOrUnavailable(
    readManagerChatMessage(yield* memberDb(userId), agentId, request.unreadFrom),
  );

  if (Option.isNone(message)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const through = new Date(unreadThroughOf(message.value.createdAt.getTime()));

  return yield* hostedStoreOrUnavailable(
    withWriteReceipt(markAgentUnread(userId, agentId, through)),
  );
});

const managerThread = (agentId: string, threadId: string) => ({
  agentId,
  kind: THREAD_KIND.MANAGER_CHAT,
  threadId,
});

const reachedThread = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  root: string,
): Effect.fn.Return<readonly ManagerChatMessage[], HostedRefusal, DatabaseServices> {
  const messages = yield* hostedStoreOrUnavailable(
    readManagerChatThread(yield* memberDb(userId), agentId, root),
  );

  if (messages.length === 0) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return messages;
});

const movedThreadMark = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  root: string,
  request: AgentReadRequest,
): Effect.fn.Return<string | undefined, HostedRefusal, DatabaseServices> {
  const thread = managerThread(agentId, root);

  if (request.readMark !== READ_MARK.UNREAD) {
    const opened = yield* hostedStoreOrUnavailable(
      readManagerChatMessage(yield* memberDb(userId), agentId, root),
    );

    if (Option.isNone(opened) || opened.value.threadRoot !== null) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }

    const now = new Date(yield* Clock.currentTimeMillis);
    const look = request.readMark === READ_MARK.READ ? markThreadRead : markThreadSeen;

    return yield* hostedStoreOrUnavailable(withWriteReceipt(look(userId, thread, now)));
  }

  const { unreadFrom } = request;
  const messages = yield* reachedThread(userId, agentId, root);

  if (unreadFrom === undefined) return undefined;
  const message = messages.find((each) => each.id === unreadFrom);

  if (message === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const through = new Date(unreadThroughOf(message.createdAt.getTime()));

  return yield* hostedStoreOrUnavailable(
    withWriteReceipt(markThreadUnread(userId, thread, through)),
  );
});

const remindedThread = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  root: string,
  until: number | null,
  messageId: string | null,
): Effect.fn.Return<AgentThreadRemindAnswer, HostedRefusal, DatabaseServices> {
  const messages = yield* reachedThread(userId, agentId, root);
  const target = messageId ?? root;

  if (!messages.some((each) => each.id === target)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const thread: ThreadMessages = (message) =>
    and(eq(message.agentId, agentId), or(eq(message.chatId, root), eq(message.threadRoot, root)));

  const txid = yield* hostedStoreOrUnavailable(
    until === null
      ? clearThreadReminders(userId, thread, null)
      : Effect.flatMap(
          messageInThread(thread, (message) => eq(message.chatId, target)),
          (found) =>
            Option.isNone(found)
              ? Effect.succeed(undefined)
              : remindThreadMessage(userId, thread, found.value, new Date(until)),
        ),
  );

  yield* refreshLiveActivitiesAfterResponse([userId]);

  return { thread: root, remindAt: until, ...(txid === undefined ? undefined : { txid }) };
});

const doneThread = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agentId: string,
  root: string,
  done: boolean,
): Effect.fn.Return<AgentThreadDoneAnswer, HostedRefusal, DatabaseServices> {
  const messages = yield* reachedThread(userId, agentId, root);

  const through = done
    ? messages.reduce((latest, each) => Math.max(latest, each.createdAt.getTime()), 0)
    : null;

  const { doneThrough, txid } = yield* hostedStoreOrUnavailable(
    withWriteReceipt(
      markThreadDone(
        userId,
        managerThread(agentId, root),
        through === null ? null : new Date(through),
      ),
    ),
  );

  return {
    thread: root,
    doneThrough: doneThrough === null ? null : doneThrough.getTime(),
    ...(txid === undefined ? undefined : { txid }),
  };
});

const reachedSession = (db: MemberDatabase, id: string) =>
  Effect.map(reachedShellSession(db, id), ({ sessionId }) => sessionId);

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

const otherChangesOf = (userId: string, agent: Agent) =>
  Effect.gen(function* () {
    const repositories = yield* hostedStoreOrUnavailable(readAgentRepositories(userId, agent.id));

    const read = yield* Effect.forEach(
      besideOwn(agent.repository, repositories),
      ({ repository, pullRequest }) => {
        if (pullRequest?.state !== PULL_REQUEST_STATE.OPEN) return Effect.succeed([]);

        return Effect.gen(function* () {
          const { bearer } = yield* repositoryPullRequestReach(userId, agent, repository);
          const subject = { organizationId: agent.organizationId, repository, author: null };

          return [yield* pullRequestChangesRead(bearer, subject, pullRequest)];
        }).pipe(
          Effect.catch((cause) =>
            Effect.as(
              Effect.logWarning(
                `another repository's changes could not be read: ${failureKind(cause)}`,
              ),
              [],
            ),
          ),
        );
      },
      { concurrency: FAN_OUT.GITHUB },
    );

    return read.flat();
  });

const signedInAgents = (seams: AgentsProcedureSeams) =>
  hosted.agents.use(accountMiddleware(seams.resolveUserId));

const summaryModelIn = (seams: AgentsProcedureSeams) =>
  Effect.map(
    HostedEnvironment,
    (environment): SummaryModelOf =>
      seams.summaryModel ??
      ((owner, workspaceId, chosen, effort) =>
        productionSummaryModel(owner, workspaceId, chosen, effort).pipe(
          Effect.provideService(HostedEnvironment, environment),
        )),
  );

interface AgentsProcedureDeps {
  readonly seams: AgentsProcedureSeams;
  readonly signedIn: ReturnType<typeof signedInAgents>;
  readonly writer: Effect.Effect<StoreWriter>;
  readonly summaryModelOf: ReturnType<typeof summaryModelIn>;
}

const inSandbox = <A, E, R>(deps: AgentsProcedureDeps, effect: Effect.Effect<A, E, R>) =>
  Effect.provide(effect, deps.seams.sandbox);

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

const workspaceToolsOf = (db: MemberDatabase, agentId: string) =>
  Effect.gen(function* () {
    const { agent, target } = yield* reachedAgentById(db, agentId);
    const runOnMac = yield* hostedStoreOrUnavailable(runOnMacStanding(agent, target));

    if (runOnMac === undefined) return {};

    return { runOnMac, machines: yield* hostedStoreOrUnavailable(defaultMachineChoices(target)) };
  });

const listOfWorkspaceProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.listOfWorkspace.effect(function* ({ input, context }) {
    const workspaceId = input.workspaceId ?? "";
    const { repository, kind, startedBy, taskStatus } = input;
    const words = input.words?.trim();
    const pullRequest = pullRequestAsked(input);

    if (
      workspaceId === "" ||
      repository === "" ||
      startedBy === "" ||
      words === "" ||
      (words?.length ?? 0) > AGENT_BOUNDS.MAX_SEARCH_CHARS ||
      Option.isNone(pullRequest)
    ) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    const [workspace] = yield* hostedStoreOrUnavailable(
      context.db.selectWorkspaces({ id: organization.id }, eq(organization.id, workspaceId)),
    );

    if (workspace === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    const offset = input.offset ?? 0;

    const listed = yield* hostedStoreOrUnavailable(
      listWorkspaceAgentLines(context.db, workspaceId, {
        ...(repository === undefined ? undefined : { repository }),
        ...(words === undefined ? undefined : { words }),
        ...(kind === undefined ? undefined : { manager: kind === AGENT_LIST_KIND.MANAGER }),
        ...(startedBy === undefined ? undefined : { startedBy }),
        ...(taskStatus === undefined ? undefined : { taskStatus }),
        ...(pullRequest.value === undefined ? undefined : { pullRequest: pullRequest.value }),
        archived: listsArchived(input.archived) ? ARCHIVED_AGENTS.INCLUDE : ARCHIVED_AGENTS.EXCLUDE,
        offset,
        limit: AGENT_BOUNDS.MAX_WORKSPACE_AGENTS + 1,
      }),
    );

    const { page, nextOffset } = listedPage(listed, offset, AGENT_BOUNDS.MAX_WORKSPACE_AGENTS);
    const summaries = yield* listedSummaries(context.db, page);

    const instructions = yield* hostedStoreOrUnavailable(
      managerInstructionsOf(
        context.db,
        page.flatMap((agent) => (agent.kind === AGENT_KIND.MANAGER ? [agent.id] : [])),
      ),
    );

    const agents = summaries.agents.map((agent) => {
      const read = instructions.get(agent.id);
      const owns = read === undefined ? null : ownsOf({ kind: AGENT_KIND.MANAGER, ...read });

      return owns === null ? agent : { ...agent, owns };
    });

    return nextOffset === null ? { agents } : { agents, nextOffset };
  });

const listOfTaskProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.listOfTask.effect(function* ({ input, context }) {
    const taskId = yield* pathUuid(input.id);
    const workspace = yield* hostedStoreOrUnavailable(readTaskWorkspace(context.db, taskId));

    if (Option.isNone(workspace)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    const agents = yield* hostedStoreOrUnavailable(
      listAgentLines(context.db, taskId, {
        includeArchived: listsArchived(input.archived),
      }),
    );

    return yield* listedSummaries(context.db, agents);
  });

const startProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.start.effect(function* ({ input, context }) {
    const taskId = yield* pathUuid(input.params.id);

    const started = yield* startRequestedAgent(
      routedSessions<TypedTurn>(context.userId),
      context.userId,
      { taskId },
      input.body,
      yield* deps.summaryModelOf,
    );

    return startAnswer(started);
  });

const createManagerProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.createManager.effect(function* ({ input, context }) {
    const started = yield* startManager(
      routedSessions<TypedTurn>(context.userId),
      context.userId,
      input,
    );

    yield* settleProposalAsk(
      context.userId,
      input.workspaceId,
      PROPOSAL_SETUP_KEY.MANAGER,
      input.proposal,
    );

    return startAnswer(started);
  });

const startFromProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.startFrom.effect(function* ({ input, context }) {
    const sourceId = yield* pathUuid(input.params.id);

    if (input.body.from?.agentId !== sourceId) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    yield* requestedChoice(input.body);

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
      return startAnswer({ agent: yield* summaryOf(context.db, made.value), created: false });
    }

    const { agent: source } = yield* reachedAgentById(context.db, sourceId);

    const started = yield* startRequestedAgent(
      routedSessions<TypedTurn>(context.userId),
      context.userId,
      placeOfAgent(source),
      input.body,
      yield* deps.summaryModelOf,
    );

    return startAnswer(started);
  });

const readButtonProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.readButton.effect(function* () {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  });

const pressButtonProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.pressButton.effect(function* () {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  });

const readProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.read.effect(function* ({ input, context }) {
    const { userId, agent } = yield* reachedAgentById(context.db, input.id);

    yield* afterResponse(
      "an agent queue's hand-on at an open",
      queueAtTouch(routedSessions, agent),
    );
    const standing = yield* standingsOf([agent.conversationId], [agent]);
    const names = yield* hostedStoreOrUnavailable(readAccountNames(pageAccounts(agent)));
    const continuedBy = yield* continuedByOf(context.db, [agent.id]);
    const macs = yield* hostedStoreOrUnavailable(devicesNamed(summaryDevices([agent])));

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
        repositories,
      ),
    };
  });

const changeProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.change.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
    const { userId, agent } = yield* reachedAgentById(context.db, input.params.id);
    const { body } = input;

    if ("title" in body && isChiefOfStaff(agent)) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    if ("title" in body) {
      const changed = yield* hostedChange(changedAgent(context.db, agent, { title: body.title }));

      yield* managerSlackAppPushed(userId, changed, agent.title, context.request);

      return yield* committedAgent(context.db, changed);
    }

    if ("archived" in body) {
      const why = body.reason === undefined ? undefined : { reason: body.reason };

      return yield* committedAgent(
        context.db,
        yield* archivedAgent(deps.seams, deps.writer, context.db, agent, body.archived, {
          by: AGENT_ARCHIVER.MEMBER,
          userId,
          ...why,
        }),
      );
    }

    if ("pinned" in body) {
      const { pinned, position } = body;

      return yield* committedAgent(
        context.db,
        yield* hostedChange(changedAgent(context.db, agent, { pinned, position })),
      );
    }

    if ("readMark" in body) {
      const txid =
        body.thread === undefined
          ? yield* movedChatMark(userId, agent.id, body)
          : yield* movedThreadMark(userId, agent.id, body.thread, body);

      const marked = yield* summaryOf(context.db, agent);

      return txid === undefined ? { agent: marked } : { agent: marked, txid };
    }

    if ("disabledServers" in body) {
      const { disabledServers } = body;

      if (agent.userId !== userId) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);

      return yield* committedAgent(
        context.db,
        yield* hostedChange(changedAgent(context.db, agent, { disabledServers })),
      );
    }

    if ("face" in body) {
      if (agent.kind !== AGENT_KIND.MANAGER) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const { face } = body;
      const changed = yield* hostedChange(changedAgent(context.db, agent, { face }));

      yield* managerSlackAppPushed(userId, changed, agent.title, context.request);

      return yield* committedAgent(context.db, changed);
    }

    if ("instructions" in body) {
      if (agent.kind !== AGENT_KIND.MANAGER) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const { instructions } = body;

      return yield* committedAgent(
        context.db,
        yield* hostedChange(changedAgent(context.db, agent, { instructions })),
      );
    }

    if ("credentialSource" in body) {
      if (agent.kind !== AGENT_KIND.MANAGER) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      if (agent.userId !== context.userId) {
        yield* workspaceAs(context.db, agent.organizationId, WORKSPACE_ROLE.ADMIN);
      }

      const { credentialSource } = body;

      return yield* committedAgent(
        context.db,
        yield* hostedChange(changedAgent(context.db, agent, { credentialSource })),
      );
    }

    if ("permissionMode" in body) {
      const { permissionMode } = body;

      const route = Option.getOrUndefined(
        yield* hostedStoreOrUnavailable(nativeRouteOfReached(agent.conversationId)),
      );

      if (!harnessTakesMode(route?.runtime, permissionMode)) {
        return yield* Effect.fail(HOSTED_REFUSAL.PERMISSION_MODE_REFUSED);
      }

      const changed = yield* committedAgent(
        context.db,
        yield* hostedChange(changedAgent(context.db, agent, { permissionMode })),
      );

      return { ...changed, permissionModeApplies: PERMISSION_MODE_APPLIES.NEXT_TURN };
    }

    const choice = yield* choiceOrInvalid(
      acceptedAgentChoice(userId, agent.organizationId, body, true, apiKeyLookupOf(agent)),
    );

    const changed = yield* hostedChange(agentChoiceWritten(context.db, agent, choice));

    return yield* committedAgent(context.db, changed);
  });

const remindThreadProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.remindThread.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
    const { userId, agent } = yield* reachedAgentById(context.db, input.params.id);

    return yield* remindedThread(
      userId,
      agent.id,
      input.params.thread,
      input.body.until,
      input.body.messageId ?? null,
    );
  });

const doneThreadProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.doneThread.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
    const { userId, agent } = yield* reachedAgentById(context.db, input.params.id);

    return yield* doneThread(userId, agent.id, input.params.thread, input.body.done);
  });

const deleteProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.delete.effect(function* ({ input, context }) {
    return yield* deletedAgent(deps.writer, context.db, input.id);
  });

const answerApprovalProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.answerApproval.effect(function* ({ input, context }) {
    const { userId, agent } = yield* reachedAgentById(context.db, input.params.id);

    return yield* answeredApproval(userId, agent, input.params.approval, input.body);
  });

const stopProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.stop.effect(function* ({ input, context }) {
    const { userId, agent } = yield* reachedAgentById(context.db, input.id);
    yield* stoppedAgent(deps.writer, userId, agent);

    return { agent: yield* summaryOf(context.db, agent) };
  });

const bootProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.boot.effect(function* ({ input, context }) {
    const { agent } = yield* reachedAgentById(context.db, input.id);
    yield* retryBoot(agent);

    return { agent: yield* summaryOf(context.db, agent) };
  });

const warmProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.warm.effect(function* ({ input, context }) {
    const { id, chat, holder } = input;
    yield* warmedAgent(
      context.db,
      id,
      chat === undefined || holder === undefined ? undefined : { chat, holder },
    );

    return { warm: true as const };
  });

const clearProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.clear.effect(function* ({ input, context }) {
    return { agent: yield* clearedAgentById(deps.writer, context.db, input.id) };
  });

const rewindProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.rewind.effect(function* ({ input, context }) {
    return {
      agent: yield* inSandbox(
        deps,
        rewoundAgentById(
          context.db,
          input.params.id,
          input.body.messageId,
          input.body.restoreFiles === true,
        ),
      ),
    };
  });

const turnChangesProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.turnChanges.effect(function* ({ input, context }) {
    yield* reachedAgentById(context.db, input.id);

    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  });

const changesProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.changes.effect(function* ({ input, context }) {
    const { userId, agent } = yield* reachedAgentById(context.db, input.id);
    const number = yield* pullRequestNumberOf(input.number === undefined ? [] : [input.number]);
    const pullRequest = yield* askedPullRequest(userId, agent, number);

    const [changes, otherPullRequests] = yield* Effect.all(
      [
        agentChangesOf(userId, agent, pullRequest),
        number === undefined ? otherChangesOf(userId, agent) : Effect.succeed([]),
      ],
      { concurrency: "unbounded" },
    );

    return { ...changes, otherPullRequests };
  });

const reviewOptionsProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.reviewOptions.effect(function* ({ input, context }) {
    const { userId, agent } = yield* reachedAgentById(context.db, input.id);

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
  });

const workspaceToolsProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.workspaceTools.effect(function* ({ input, context }) {
    return yield* workspaceToolsOf(context.db, input.id);
  });

const setDefaultMachineProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.setDefaultMachine.effect(function* ({ input, context }) {
    const { agent, target } = yield* reachedAgentById(context.db, input.params.id);

    const { machineId } = input.body;
    const choices = yield* hostedStoreOrUnavailable(defaultMachineChoices(target));

    if (!choices.some((machine) => machine.id === machineId)) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
    }

    yield* hostedStoreOrUnavailable(updateAgentTargetDevice(context.db, agent.id, machineId));

    return yield* workspaceToolsOf(context.db, agent.id);
  });

const sandboxResumeProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.sandboxResume.effect(function* ({ input, context }) {
    return { sandbox: yield* inSandbox(deps, resumedAgentSandbox(context.db, input.id)) };
  });

const sandboxResetProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.sandboxReset.effect(function* ({ input, context }) {
    return { agent: yield* resetAgentSandboxById(deps.writer, context.db, input.id) };
  });

const terminalsProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.terminals.effect(function* ({ input, context }) {
    const sessionId = yield* reachedSession(context.db, input.id);
    const listedAt = yield* Clock.currentTimeMillis;
    const listed = yield* inSandbox(deps, listedShells(sessionId));

    if (sessionId !== undefined) {
      yield* withRecordedSandbox(sessionId, (sandboxName) =>
        keptSandboxTerminals(
          sandboxName,
          listed.terminals.map((terminal) => terminal.id),
          listedAt,
        ),
      );
    }

    return listed;
  });

const openTerminalProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.openTerminal.effect(function* ({ input, context }) {
    const { sessionId, agent, machine } = yield* reachedShellSession(context.db, input.params.id);

    if (machine !== AGENT_MACHINE.DEVICE) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);

    if (sessionId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
    const { title } = input.body;

    const terminalId = randomUUID();

    yield* withRecordedSandbox(sessionId, (sandboxName) =>
      recordedTerminalOpened(sandboxName, terminalId),
    );

    const environment = yield* agentEnvironmentOf(agent, AGENT_MACHINE.VERCEL).pipe(
      Effect.catch(() => Effect.as(Effect.logWarning("a terminal's variables were not read"), {})),
    );

    const opened = yield* inSandbox(
      deps,
      Effect.gen(function* () {
        const sandbox = yield* AgentSandbox;

        const started = yield* sandboxOrUpstream(
          startedWaking(sessionId, sandbox.start(sessionId, terminalId, title, environment)),
        );

        if (Result.isFailure(started)) {
          yield* withRecordedSandbox(sessionId, (sandboxName) =>
            recordedTerminalEnded(sandboxName, terminalId),
          );

          return yield* Effect.fail(shellRefusal(started.failure));
        }

        yield* withRecordedSandbox(sessionId, (sandboxName) =>
          recordedTerminalOpened(sandboxName, terminalId),
        );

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
  });

const renameTerminalProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.renameTerminal.effect(function* ({ input, context }) {
    const terminalId = yield* pathUuid(input.params.terminal);
    const sessionId = yield* reachedSession(context.db, input.params.id);

    if (sessionId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    const { title } = input.body;

    return yield* inSandbox(
      deps,
      Effect.gen(function* () {
        const sandbox = yield* AgentSandbox;
        const renamed = yield* sandboxOrUpstream(sandbox.rename(sessionId, terminalId, title));

        if (Result.isFailure(renamed)) return yield* Effect.fail(shellRefusal(renamed.failure));

        return yield* listedShells(sessionId);
      }),
    );
  });

const runActionProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.runAction.effect(function* ({ input, context }) {
    const actionId = yield* pathUuid(input.action);

    return yield* inSandbox(deps, ranRunAction(context.db, input.id, actionId));
  });

const stopRunActionProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.stopRunAction.effect(function* ({ input, context }) {
    const actionId = yield* pathUuid(input.action);

    return yield* inSandbox(deps, stoppedRunAction(context.db, input.id, actionId));
  });

const runActionOutputProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.runActionOutput.effect(function* ({ input, context }) {
    const actionId = yield* pathUuid(input.action);

    return yield* inSandbox(deps, runActionOutput(context.db, input.id, actionId, input.at));
  });

const endTerminalProcedure = (deps: AgentsProcedureDeps) =>
  deps.signedIn.endTerminal.effect(function* ({ input, context }) {
    const terminalId = yield* pathUuid(input.terminal);
    const sessionId = yield* reachedSession(context.db, input.id);

    if (sessionId === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return yield* inSandbox(
      deps,
      Effect.gen(function* () {
        const sandbox = yield* AgentSandbox;
        const killed = yield* sandboxOrUpstream(sandbox.kill(sessionId, terminalId));
        yield* withRecordedSandbox(sessionId, (sandboxName) =>
          recordedTerminalEnded(sandboxName, terminalId),
        );

        if (Result.isFailure(killed)) return yield* Effect.fail(shellRefusal(killed.failure));
        const listed = yield* listedShells(sessionId);
        yield* sandboxLetGo(sessionId);

        return listed;
      }),
    );
  });

export function agentsProcedures(
  seams: AgentsProcedureSeams,
): ContractedRouter<HostedContract["agents"], HostedProcedureContext> {
  const deps: AgentsProcedureDeps = {
    seams,
    signedIn: signedInAgents(seams),
    writer: storeWriter({ tools: CODER_TOOL_SET }),
    summaryModelOf: summaryModelIn(seams),
  };

  return {
    listOfWorkspace: listOfWorkspaceProcedure(deps),
    listOfTask: listOfTaskProcedure(deps),
    start: startProcedure(deps),
    createManager: createManagerProcedure(deps),
    startFrom: startFromProcedure(deps),
    readButton: readButtonProcedure(deps),
    pressButton: pressButtonProcedure(deps),
    read: readProcedure(deps),
    change: changeProcedure(deps),
    remindThread: remindThreadProcedure(deps),
    doneThread: doneThreadProcedure(deps),
    delete: deleteProcedure(deps),
    answerApproval: answerApprovalProcedure(deps),
    stop: stopProcedure(deps),
    boot: bootProcedure(deps),
    warm: warmProcedure(deps),
    clear: clearProcedure(deps),
    rewind: rewindProcedure(deps),
    turnChanges: turnChangesProcedure(deps),
    changes: changesProcedure(deps),
    reviewOptions: reviewOptionsProcedure(deps),
    workspaceTools: workspaceToolsProcedure(deps),
    setDefaultMachine: setDefaultMachineProcedure(deps),
    sandboxResume: sandboxResumeProcedure(deps),
    sandboxReset: sandboxResetProcedure(deps),
    terminals: terminalsProcedure(deps),
    openTerminal: openTerminalProcedure(deps),
    renameTerminal: renameTerminalProcedure(deps),
    runAction: runActionProcedure(deps),
    stopRunAction: stopRunActionProcedure(deps),
    runActionOutput: runActionOutputProcedure(deps),
    endTerminal: endTerminalProcedure(deps),
  };
}
