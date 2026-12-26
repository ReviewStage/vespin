import { createHash, randomBytes } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import { INTEGRATION_INSTALLATION_STATUS } from "@repo/database/integration-vocabulary";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import {
  type Automation,
  type AutomationChanges,
  type AutomationRunInHistory,
  automationRunByKey,
  automationRunPayload,
  automationRunsOn,
  createAutomationCommitted,
  deleteAutomationCommitted,
  listAutomationRuns,
  readAutomation,
  recordAutomationRun,
  takeOverAutomationCommitted,
  updateAutomationCommitted,
} from "@repo/database/models/automation-store";
import { workspaceIntegrationInstallations } from "@repo/database/models/integration-installation-store";
import { recordOrigin } from "@repo/database/models/origins";
import { reachedSlackInstallation } from "@repo/database/models/slack-installation-store";
import { isWorkspaceMember, personalWorkspaceOf } from "@repo/database/models/workspace-store";
import { ORIGIN_KIND } from "@repo/database/origin-vocabulary";
import { AGENT_STATUS, type AgentRunsOnRequest } from "@repo/features/agent-wire";
import { handedOnRuns } from "@repo/features/automation-live";
import { readSchedule, SCHEDULE_REFUSAL } from "@repo/features/automation-schedule";
import {
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  AUTOMATION_WEBHOOK,
  type AutomationAction,
  type AutomationRunSummary,
  type AutomationScope,
  type AutomationSummary,
  type AutomationTarget,
  type AutomationTrigger,
  type automationChangeRequestSchema,
  type automationCreateRequestSchema,
} from "@repo/features/automation-wire";
import { TRIGGER_PROVIDER, type TriggerProvider } from "@repo/features/trigger-catalog";
import type { SandboxRegistry } from "@repo/sandbox";
import { Clock, DateTime, Effect, Option, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { acceptedAgentChoice } from "../agents/coder-host/start.js";
import {
  type AgentTurnStanding,
  agentFailureOf,
  statusOfStanding,
} from "../agents/coder-host/status.js";
import { standingsOf } from "../agents/coder-host/stop.js";
import {
  recordServerEvent,
  SERVER_AUTOMATION_CHANGE_ACTION,
  SERVER_EVENT,
  type ServerAutomationSource,
} from "../events/server-events.js";
import type { GitHubApp } from "../github/github-app.js";
import { workspaceRepository } from "../github/workspace-repository.js";
import { ownRowOfClientId } from "../http/client-id.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import type { ModelCatalog } from "../providers/model-catalog.js";
import type { SlackBot } from "../slack/slack-bot.js";
import { joinTriggerChannels, type SlackChannelStanding } from "../slack/slack-channels.js";
import { LinearApp } from "../triggers/linear/linear-app-config.js";
import { SentryApp } from "../triggers/sentry/sentry-app-config.js";
import {
  AutomationCadence,
  cadenceOrUnavailable,
  schedulesForgotten,
} from "./automation-cadence.js";
import { executeAutomationRun, type SessionsForAccount } from "./automation-runs.js";

const WEBHOOK_SECRET_BYTES = 32;

interface WebhookSecret {
  readonly secret: string;
  readonly hash: string;
}

function mintWebhookSecret(): WebhookSecret {
  const secret = randomBytes(WEBHOOK_SECRET_BYTES).toString("base64url");

  return { secret, hash: createHash("sha256").update(secret).digest("hex") };
}

const firstDue = /* @__PURE__ */ Effect.fnUntraced(function* (
  trigger: AutomationTrigger,
  now: number,
  settingToRun: boolean,
): Effect.fn.Return<Date | null, HostedRefusal> {
  if (trigger.kind !== AUTOMATION_TRIGGER.SCHEDULE) return null;
  const read = readSchedule(trigger, new Date(now));

  if (Result.isSuccess(read)) return read.success;

  if (read.failure === SCHEDULE_REFUSAL.PAST && !settingToRun) return null;

  return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
});

const checkedAction = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  action: AutomationAction,
): Effect.fn.Return<AutomationAction, HostedRefusal, DatabaseServices | ModelCatalog> {
  if (action.choice === undefined) return action;
  yield* acceptedAgentChoice(userId, workspaceId, action.choice).pipe(
    Effect.catchTag("ModelChoiceRefused", () => Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)),
  );

  return action;
});

function agentOf(
  id: string,
  title: string | null,
  agent: { readonly createdAt: Date; readonly brief: AutomationRunInHistory["agentBrief"] },
  ownKey: boolean,
  standing: AgentTurnStanding,
  now: number,
  handedOn: boolean,
): NonNullable<AutomationRunSummary["agent"]> {
  const status = handedOn ? AGENT_STATUS.COMPLETED : statusOfStanding(agent, standing, now);
  const failureReason = status === AGENT_STATUS.FAILED ? agentFailureOf(standing.turn) : undefined;

  return {
    id,
    title,
    status,
    ownKey,
    ...(failureReason === undefined ? undefined : { failureReason }),
  };
}

function runSummaryOf(
  run: AutomationRunInHistory,
  standingOf: (conversationId: string) => AgentTurnStanding,
  now: number,
  readerId: string,
  handedOn: boolean,
): AutomationRunSummary {
  const agent =
    run.agentId === null || run.agentConversationId === null || run.agentCreatedAt === null
      ? null
      : agentOf(
          run.agentId,
          run.agentTitle,
          { createdAt: run.agentCreatedAt, brief: run.agentBrief },
          run.agentUserId === readerId,
          standingOf(run.agentConversationId),
          now,
          handedOn,
        );

  return {
    id: run.id,
    firing: run.firing,
    status: run.status,
    reason: run.reason,
    agent,
    firedAt: run.firedAt.getTime(),
    settledAt: run.settledAt?.getTime() ?? null,
  };
}

export const runSummaries = /* @__PURE__ */ Effect.fnUntraced(function* (
  readerId: string,
  runs: readonly AutomationRunInHistory[],
): Effect.fn.Return<readonly AutomationRunSummary[], HostedRefusal, DatabaseServices> {
  const agents = runs.flatMap(({ agentId, agentConversationId }) =>
    agentId === null || agentConversationId === null
      ? []
      : [{ id: agentId, conversationId: agentConversationId }],
  );

  const standingOf = yield* standingsOf(
    agents.map(({ conversationId }) => conversationId),
    agents,
  );

  const now = yield* Clock.currentTimeMillis;

  const handedOn = handedOnRuns(runs);

  return runs.map((run) => runSummaryOf(run, standingOf, now, readerId, handedOn.has(run.id)));
});

export const summaryOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  automation: Automation,
): Effect.fn.Return<AutomationSummary, HostedRefusal, DatabaseServices> {
  const newest = yield* hostedStoreOrUnavailable(listAutomationRuns(userId, automation.id, 1));
  const [lastRun] = yield* runSummaries(userId, newest);

  return {
    id: automation.id,
    taskId: null,
    taskName: null,
    workspaceId: automation.organizationId,
    name: automation.name,
    enabled: automation.enabled,
    pausedReason: null,
    pausedFor: automation.pausedFor,
    trigger: automation.trigger,
    action: automation.action,
    guards: automation.guards,
    nextRunAt: automation.nextRunAt?.getTime() ?? null,
    lastRun: lastRun ?? null,
    createdAt: automation.createdAt.getTime(),
    updatedAt: automation.updatedAt.getTime(),
    scope: automation.scope,
    repositories: automation.repositories,
    target:
      automation.targetKind === AUTOMATION_TARGET.SAME_AGENT
        ? { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: automation.targetAgentId }
        : { kind: AUTOMATION_TARGET.NEW_AGENT },
    archiveSuccessful: automation.archiveSuccessful,
    preset: automation.preset,
    runsOn: automationRunsOn(automation),
    mine: automation.userId === userId,
    creatorId: automation.userId,
  };
});

const checkedTarget = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  organizationId: string,
  target: AutomationTarget,
): Effect.fn.Return<AutomationTarget, HostedRefusal, DatabaseServices> {
  if (target.kind === AUTOMATION_TARGET.NEW_AGENT || target.agentId === null) return target;
  const agent = yield* hostedStoreOrUnavailable(readVisibleAgent(userId, target.agentId));

  if (Option.isNone(agent) || agent.value.organizationId !== organizationId) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: agent.value.id };
});

const checkedScope = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  organizationId: string,
  scope: AutomationScope,
): Effect.fn.Return<AutomationScope, HostedRefusal, DatabaseServices> {
  if (scope === AUTOMATION_SCOPE.PERSONAL) return scope;
  const personal = yield* hostedStoreOrUnavailable(personalWorkspaceOf(userId));

  if (Option.isSome(personal) && personal.value === organizationId) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return scope;
});

function checkTriggerRepositories(
  trigger: AutomationTrigger,
  repositories: readonly string[],
): Effect.Effect<void, HostedRefusal> {
  return trigger.kind === AUTOMATION_TRIGGER.GITHUB && repositories.length === 0
    ? Effect.fail(HOSTED_REFUSAL.NO_REPOSITORY)
    : Effect.void;
}

const triggerConfigured = /* @__PURE__ */ Effect.fnUntraced(function* (
  organizationId: string,
  provider: TriggerProvider,
): Effect.fn.Return<boolean, never, LinearApp | SentryApp> {
  switch (provider) {
    case TRIGGER_PROVIDER.SLACK:
      return true;
    case TRIGGER_PROVIDER.SENTRY:
      return Result.isSuccess(
        yield* Effect.result((yield* SentryApp).workspaceSettings(organizationId)),
      );
    case TRIGGER_PROVIDER.LINEAR:
      return Result.isSuccess(
        yield* Effect.result((yield* LinearApp).workspaceSettings(organizationId)),
      );
  }
});

const triggerConnected = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  organizationId: string,
  provider: TriggerProvider,
): Effect.fn.Return<boolean, HostedRefusal, DatabaseServices> {
  if (provider === TRIGGER_PROVIDER.SLACK) {
    return Option.isSome(
      yield* hostedStoreOrUnavailable(reachedSlackInstallation(db, organizationId)),
    );
  }

  const installations = yield* hostedStoreOrUnavailable(
    workspaceIntegrationInstallations(db, organizationId),
  );

  return installations.some(
    (row) => row.provider === provider && row.status === INTEGRATION_INSTALLATION_STATUS.ACTIVE,
  );
});

const checkTriggerIntegration = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  organizationId: string,
  trigger: AutomationTrigger,
  saved?: AutomationTrigger,
): Effect.fn.Return<void, HostedRefusal, DatabaseServices | LinearApp | SentryApp> {
  if (trigger.kind !== AUTOMATION_TRIGGER.INTEGRATION) return;
  const { provider } = trigger;

  if (saved?.kind === AUTOMATION_TRIGGER.INTEGRATION && saved.provider === provider) return;

  if (!(yield* triggerConfigured(organizationId, provider))) {
    return yield* Effect.fail(HOSTED_REFUSAL.TRIGGER_UNAVAILABLE);
  }

  if (!(yield* triggerConnected(db, organizationId, provider))) {
    return yield* Effect.fail(HOSTED_REFUSAL.TRIGGER_NOT_CONNECTED);
  }
});

const reachedRepositories = /* @__PURE__ */ Effect.fnUntraced(function* (
  organizationId: string,
  repositories: readonly string[],
): Effect.fn.Return<
  readonly string[],
  HostedRefusal,
  GitHubApp | HttpClient.HttpClient | DatabaseServices
> {
  const reached = yield* Effect.forEach(repositories, (repository) =>
    workspaceRepository(organizationId, repository, undefined),
  );

  return reached.map((one) => one.repository.fullName);
});

interface Standing {
  readonly organizationId: string;
  readonly repositories: readonly string[];
}

const standingOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  made: typeof automationCreateRequestSchema.Type,
): Effect.fn.Return<Standing, HostedRefusal, DatabaseServices | GitHubApp | HttpClient.HttpClient> {
  if (made.taskId !== undefined || made.workspaceId === undefined) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const member = yield* hostedStoreOrUnavailable(isWorkspaceMember(userId, made.workspaceId));

  if (made.repositories === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  if (!member) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const repositories = yield* reachedRepositories(made.workspaceId, made.repositories);

  return { organizationId: made.workspaceId, repositories };
});

const changesOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  standing: Automation,
  asked: typeof automationChangeRequestSchema.Type,
): Effect.fn.Return<
  { readonly changes: AutomationChanges; readonly webhookSecret: string | undefined },
  HostedRefusal,
  | DatabaseServices
  | ModelCatalog
  | GitHubApp
  | HttpClient.HttpClient
  | SandboxRegistry
  | LinearApp
  | SentryApp
> {
  const now = yield* Clock.currentTimeMillis;

  const newTrigger =
    asked.trigger?.kind === AUTOMATION_TRIGGER.WEBHOOK &&
    standing.trigger.kind === AUTOMATION_TRIGGER.WEBHOOK
      ? undefined
      : asked.trigger;

  const trigger = newTrigger ?? standing.trigger;
  const enabled = asked.enabled ?? standing.enabled;

  const reschedules =
    newTrigger !== undefined || (asked.enabled !== undefined && asked.enabled !== standing.enabled);

  const due = yield* firstDue(trigger, now, reschedules && enabled);
  yield* checkTriggerIntegration(
    yield* memberDb(userId),
    standing.organizationId,
    trigger,
    standing.trigger,
  );

  const kept =
    asked.action === undefined ||
    asked.action.disabledServers !== undefined ||
    standing.action.disabledServers === undefined
      ? asked.action
      : { ...asked.action, disabledServers: standing.action.disabledServers };

  const action =
    kept === undefined ? undefined : yield* checkedAction(userId, standing.organizationId, kept);

  const becameWebhook =
    newTrigger?.kind === AUTOMATION_TRIGGER.WEBHOOK &&
    standing.trigger.kind !== AUTOMATION_TRIGGER.WEBHOOK;

  if (asked.webhookSecretHash !== undefined && trigger.kind !== AUTOMATION_TRIGGER.WEBHOOK) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const webhook =
    becameWebhook && asked.webhookSecretHash === undefined ? mintWebhookSecret() : undefined;

  const secretHash = asked.webhookSecretHash ?? webhook?.hash;

  const scope =
    asked.scope === undefined
      ? undefined
      : yield* checkedScope(userId, standing.organizationId, asked.scope);

  const target =
    asked.target === undefined
      ? undefined
      : yield* checkedTarget(userId, standing.organizationId, asked.target);

  yield* checkTriggerRepositories(trigger, asked.repositories ?? standing.repositories);

  const repositories =
    asked.repositories === undefined
      ? undefined
      : yield* reachedRepositories(standing.organizationId, asked.repositories);

  const changes: AutomationChanges = {
    ...(asked.name === undefined ? undefined : { name: asked.name }),
    ...(asked.enabled === undefined ? undefined : { enabled: asked.enabled }),
    ...(newTrigger === undefined ? undefined : { trigger: newTrigger }),
    ...(action === undefined ? undefined : { action }),
    ...(asked.guards === undefined ? undefined : { guards: asked.guards }),
    ...(reschedules ? { nextRunAt: enabled ? due : null } : undefined),
    ...(secretHash === undefined ? undefined : { webhookSecretHash: secretHash }),
    ...(scope === undefined ? undefined : { scope }),
    ...(repositories === undefined ? undefined : { repositories }),
    ...(target === undefined ? undefined : { target }),
    ...(asked.archiveSuccessful === undefined
      ? undefined
      : { archiveSuccessful: asked.archiveSuccessful }),
  };

  return { changes, webhookSecret: webhook?.secret };
});

type AutomationWriteServices =
  | DatabaseServices
  | ModelCatalog
  | GitHubApp
  | HttpClient.HttpClient
  | SandboxRegistry
  | SlackBot
  | LinearApp
  | SentryApp;

export interface AutomationWritten {
  readonly automation: AutomationSummary;
  readonly webhookSecret: string | undefined;
  readonly txid: string | undefined;
  readonly slackChannels?: readonly SlackChannelStanding[] | undefined;
}

export const checkedAutomationCreate = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  made: typeof automationCreateRequestSchema.Type,
) {
  const now = yield* Clock.currentTimeMillis;
  const nextRunAt = yield* firstDue(made.trigger, now, true);
  const standing = yield* standingOf(userId, made);
  yield* checkTriggerIntegration(yield* memberDb(userId), standing.organizationId, made.trigger);
  const action = yield* checkedAction(userId, standing.organizationId, made.action);
  yield* checkTriggerRepositories(made.trigger, standing.repositories);

  const scope = yield* checkedScope(
    userId,
    standing.organizationId,
    made.scope ?? AUTOMATION_SCOPE.PERSONAL,
  );

  const target = yield* checkedTarget(
    userId,
    standing.organizationId,
    made.target ?? { kind: AUTOMATION_TARGET.NEW_AGENT },
  );

  return { nextRunAt, action, standing, scope, target };
});

export const createAutomationAs = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  made: typeof automationCreateRequestSchema.Type,
  source: ServerAutomationSource,
  runsOn: AgentRunsOnRequest | null,
  privateManagerId: string | null,
): Effect.fn.Return<AutomationWritten, HostedRefusal, AutomationWriteServices> {
  const { nextRunAt, action, standing, scope, target } = yield* checkedAutomationCreate(
    userId,
    made,
  );

  const webhook =
    made.trigger.kind === AUTOMATION_TRIGGER.WEBHOOK ? mintWebhookSecret() : undefined;

  const { id } = made;

  const created = yield* hostedStoreOrUnavailable(
    createAutomationCommitted(userId, {
      ...(id === undefined ? undefined : { id }),
      organizationId: standing.organizationId,
      repositories: standing.repositories,
      name: made.name,
      trigger: made.trigger,
      action,
      guards: made.guards ?? AUTOMATION_DEFAULT_GUARDS,
      nextRunAt,
      webhookSecretHash: webhook?.hash ?? null,
      scope,
      target,
      privateManagerId,
      archiveSuccessful: made.archiveSuccessful ?? true,
      preset: made.preset ?? null,
      runsOn,
    }),
  );

  const cadence = yield* AutomationCadence;

  if (Option.isNone(created)) {
    if (id === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    const held = yield* ownRowOfClientId(
      hostedStoreOrUnavailable(readAutomation(userId, id)),
      (automation) => automation.userId === userId,
    );

    if (Option.isNone(held)) {
      const member = yield* hostedStoreOrUnavailable(
        isWorkspaceMember(userId, standing.organizationId),
      );

      return yield* Effect.fail(member ? HOSTED_REFUSAL.ID_TAKEN : HOSTED_REFUSAL.NOT_FOUND);
    }

    yield* cadenceOrUnavailable(cadence.keep(held.value));

    return {
      automation: yield* summaryOf(userId, held.value),
      webhookSecret: undefined,
      txid: undefined,
      slackChannels: yield* joinTriggerChannels(held.value.organizationId, held.value.trigger),
    };
  }

  yield* cadenceOrUnavailable(cadence.keep(created.value.automation));
  yield* recordServerEvent(
    SERVER_EVENT.AUTOMATION_CREATE,
    { userId, workspaceId: standing.organizationId },
    {
      trigger_kind: made.trigger.kind,
      source,
    },
  );

  return {
    automation: yield* summaryOf(userId, created.value.automation),
    webhookSecret: webhook?.secret,
    txid: created.value.txid,
    slackChannels: yield* joinTriggerChannels(standing.organizationId, made.trigger),
  };
});

const takenOverAs = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  standing: Automation,
  asked: typeof automationChangeRequestSchema.Type,
  source: ServerAutomationSource,
) {
  if (Object.keys(asked).length > 1) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  const written = yield* hostedStoreOrUnavailable(takeOverAutomationCommitted(userId, standing.id));

  if (Option.isNone(written)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  yield* cadenceOrUnavailable((yield* AutomationCadence).keep(written.value.automation));
  yield* recordServerEvent(
    SERVER_EVENT.AUTOMATION_CHANGE,
    { userId, workspaceId: standing.organizationId },
    { action: SERVER_AUTOMATION_CHANGE_ACTION.EDIT, source },
  );

  return {
    automation: yield* summaryOf(userId, written.value.automation),
    webhookSecret: undefined,
    txid: written.value.txid,
  };
});

export const changeAutomationAs = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  standing: Automation,
  asked: typeof automationChangeRequestSchema.Type,
  source: ServerAutomationSource,
  runsOn: AgentRunsOnRequest | undefined,
): Effect.fn.Return<AutomationWritten, HostedRefusal, AutomationWriteServices> {
  if (asked.takeOver === true) return yield* takenOverAs(userId, standing, asked, source);
  const { changes, webhookSecret } = yield* changesOf(userId, standing, asked);

  const written = yield* hostedStoreOrUnavailable(
    updateAutomationCommitted(userId, standing.id, {
      ...changes,
      ...(runsOn === undefined ? undefined : { runsOn }),
    }),
  );

  if (Option.isNone(written)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  yield* cadenceOrUnavailable((yield* AutomationCadence).keep(written.value.automation));
  yield* recordServerEvent(
    SERVER_EVENT.AUTOMATION_CHANGE,
    { userId, workspaceId: standing.organizationId },
    { action: SERVER_AUTOMATION_CHANGE_ACTION.EDIT, source },
  );

  return {
    automation: yield* summaryOf(userId, written.value.automation),
    webhookSecret,
    txid: written.value.txid,
    slackChannels:
      asked.trigger === undefined && asked.enabled !== true
        ? undefined
        : yield* joinTriggerChannels(standing.organizationId, written.value.automation.trigger),
  };
});

export const removeAutomationAs = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  standing: Automation,
  source: ServerAutomationSource,
): Effect.fn.Return<string, HostedRefusal, DatabaseServices> {
  const deleted = yield* hostedStoreOrUnavailable(deleteAutomationCommitted(userId, standing.id));

  if (Option.isNone(deleted)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  yield* schedulesForgotten([standing]);
  yield* recordServerEvent(
    SERVER_EVENT.AUTOMATION_CHANGE,
    { userId, workspaceId: standing.organizationId },
    { action: SERVER_AUTOMATION_CHANGE_ACTION.DELETE, source },
  );

  return deleted.value.txid;
});

export interface AutomationRanNow {
  readonly run: AutomationRunSummary;
  readonly made: boolean;
  readonly txid: string | undefined;
}

export const memberAskedRun = (userId: string) => (runId: string) =>
  recordOrigin({
    source: { kind: ORIGIN_KIND.AUTOMATION_RUN, runId },
    requesterUserId: userId,
  }).pipe(
    Effect.asVoid,
    Effect.catchTag("OriginSourceGone", () => Effect.void),
  );

export interface RunAutomationNowInput {
  readonly payload?: string | undefined;
  readonly replayRunId?: string | undefined;
}

const resolvedWebhookBody = Effect.fnUntraced(function* (
  userId: string,
  automation: Automation,
  input: RunAutomationNowInput | undefined,
): Effect.fn.Return<string | undefined, HostedRefusal, DatabaseServices> {
  if (input?.payload === undefined && input?.replayRunId === undefined) return undefined;

  if (input.payload !== undefined && input.replayRunId !== undefined) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  if (automation.trigger.kind !== AUTOMATION_TRIGGER.WEBHOOK) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  if (input.payload !== undefined) {
    if (
      input.payload.includes("\u0000") ||
      Buffer.byteLength(input.payload, "utf8") > AUTOMATION_WEBHOOK.MAX_BODY_BYTES
    ) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    return input.payload;
  }

  const { replayRunId } = input;

  if (replayRunId === undefined) return undefined;

  const found = yield* hostedStoreOrUnavailable(
    automationRunPayload(userId, automation.id, replayRunId),
  );

  if (Option.isNone(found)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  if (found.value === null) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return found.value;
});

export const runAutomationNowAs = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  automation: Automation,
  key: string,
  sessionsFor: SessionsForAccount,
  linkCaller: (runId: string) => Effect.Effect<void, StoreFailure, DatabaseServices> = () =>
    Effect.void,
  input?: RunAutomationNowInput,
): Effect.fn.Return<
  AutomationRanNow,
  HostedRefusal,
  DatabaseServices | ModelCatalog | GitHubApp | HttpClient.HttpClient | SandboxRegistry
> {
  const webhookBody = yield* resolvedWebhookBody(userId, automation, input);
  const firedAt = yield* DateTime.nowAsDate;

  const recorded = yield* hostedStoreOrUnavailable(
    recordAutomationRun(
      automation,
      webhookBody === undefined
        ? {
            dedupeKey: key,
            firing: { kind: AUTOMATION_FIRING.MANUAL, userId },
            firedAt,
          }
        : {
            dedupeKey: key,
            firing: {
              kind: AUTOMATION_FIRING.WEBHOOK,
              bytes: Buffer.byteLength(webhookBody, "utf8"),
            },
            payload: webhookBody,
            firedAt,
          },
    ),
  );

  if (Option.isSome(recorded)) {
    yield* linkCaller(recorded.value.id).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`a run's caller was not linked to it: ${failure._tag}`),
      ),
    );
    yield* executeAutomationRun(sessionsFor, recorded.value, { bypassPause: true });
  }

  const run = yield* hostedStoreOrUnavailable(automationRunByKey(userId, automation.id, key));

  if (Option.isNone(run)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const [summary] = yield* runSummaries(userId, [run.value]);

  if (summary === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return {
    run: summary,
    made: Option.isSome(recorded),
    txid: Option.isSome(recorded) ? recorded.value.txid : undefined,
  };
});
