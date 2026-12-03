import { endLineContinues, settledFailure } from "@repo/features/agent-continue-model";
import { LIMIT_REACHED_WORDS } from "@repo/features/agent-failure-words";
import { AGENT_PART, agentParts, endTurnSummary } from "@repo/features/agent-parts";
import {
  ACTION,
  billingRequiredWords,
  credentialMissingWords,
  deviceAwayWords,
  HOST_REMOVED,
  keyUnreadableWords,
  localAgentRefusalWords,
  MESSAGE_NOT_SENT,
  messageFailureWords,
  NOT_HEARD_BACK,
  type RefusedCall,
  type RefusingDevice,
  SHARED_FAILURE_NOTE,
  startFailureWords,
} from "@repo/features/agent-refusal-words";
import { modelsInWorkspace } from "@repo/features/agent-runtime-models";
import { newerTurn, turnAgentStatus, turnOpen } from "@repo/features/agent-status";
import { AGENT_CALL_FAILURE, type AgentCallFailure } from "@repo/features/agent-view";
import {
  AGENT_ARCHIVER,
  AGENT_FAILURE,
  AGENT_PAYER,
  AGENT_RUNTIME,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentArchivedBy,
  type AgentAttachment,
  type AgentFailure,
  type AgentPayer,
  type AgentPullRequest,
  type AgentPullRequestAnswer,
  type AgentRuntime,
  type AgentSender,
  type AgentStatus,
  type AgentSummary,
  type AgentTranscriptMessage,
  type AgentTurn,
  type AgentUsage,
  CONTEXT_WINDOW,
  LOCAL_AGENT_REFUSAL,
  type MessageComment,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { BILLING_REFUSAL } from "@repo/features/billing-refusal-wire";
import {
  FAILURE_REASON,
  type Failure,
  type FailureReason,
  remedyLabel,
} from "@repo/features/failure-remedy";
import { agentGlyphState, GLYPH_STATE, type GlyphState } from "@repo/features/glyph-state";
import { HARNESS_SPEC, harnessOfProvider, planPayerOfHarness } from "@repo/features/harness-spec";
import type { ManagerFace } from "@repo/features/manager-face";
import { contextWindowsOf, effortLabel, SPEED_WORD, windowOf } from "@repo/features/model-effort";
import { agentName, modelLabel, providerOf } from "@repo/features/model-label";
import { readModelChoice } from "@repo/features/model-search";
import {
  type CatalogModel,
  type ContextWindows,
  type MacOffer,
  MODEL_PROVIDER,
  MODEL_SPEED,
  type ModelChoice,
  type ModelProvider,
  type ModelSpeed,
  NO_EFFORT,
} from "@repo/features/models-wire";
import { formatCompact, formatUsd } from "@repo/features/number-format";
import { plainWords } from "@repo/features/plain-words";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { PULL_REQUEST_STATE_LABEL, QUEUED_LABEL } from "@repo/features/pull-request-model";
import {
  REPOSITORY_UNREACHED,
  type RepositoryUnreached,
} from "@repo/features/repository-reach-wire";
import { agentStillWriting, inPullRequestOrder } from "@repo/features/task-agents-model";
import type { DescriptionEditor, TaskPullRequestLine } from "@repo/features/task-wire";
import { dayAndTimeText, dueText } from "@repo/features/time-format";
import { githubLineOf } from "@repo/features/transcript-lines";
import { isAgentTurn, opensTurn } from "@repo/features/voice-call-lines";
import { andList, countWords, readFailedWords, TERM } from "@repo/features/words";
import type { FormerMember, WorkspaceMember } from "@repo/features/workspace-wire";
import {
  ACTOR_KIND,
  ACTOR_STATE,
  type Actor,
  type ActorState,
  APP_ACTOR,
  githubLoginActor,
  personActor,
  SOMEONE_REASON,
} from "@repo/ui/actor-model";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, TURN_STATUS } from "@repo/wire";
import { Predicate } from "effect";

const LINE_SEPARATOR = " · ";

const PAYER_WORDS = {
  [AGENT_PAYER.CLAUDE_SUBSCRIPTION]: "Claude plan",
  [AGENT_PAYER.CHATGPT_SUBSCRIPTION]: "Codex plan",
  [AGENT_PAYER.GEMINI_SUBSCRIPTION]: "Google AI plan",
  [AGENT_PAYER.APP]: `${PRODUCT_NAME}'s API key`,
  [AGENT_PAYER.MAC_SIGN_IN]: "Mac's sign-in",
} as const satisfies Record<Exclude<AgentPayer, typeof AGENT_PAYER.API_KEY>, string>;

const PLAN_PAYER_KIND = {
  [AGENT_PAYER.CLAUDE_SUBSCRIPTION]: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  [AGENT_PAYER.CHATGPT_SUBSCRIPTION]: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
  [AGENT_PAYER.GEMINI_SUBSCRIPTION]: PROVIDER_KEY_KIND.GEMINI_PLAN,
} as const satisfies Partial<Record<AgentPayer, ProviderKeyKind>>;

type PlanPayer = keyof typeof PLAN_PAYER_KIND;

function planPayer(payer: AgentPayer | undefined): payer is PlanPayer {
  return payer !== undefined && payer in PLAN_PAYER_KIND;
}

export function payerPlanOf(
  payer: AgentPayer | undefined,
  subscriptions: readonly SubscriptionKeySummary[] | undefined,
  subscriptionId: string | undefined,
  next: boolean,
  teammate = false,
): SubscriptionKeySummary | undefined {
  if (teammate || !planPayer(payer) || subscriptions === undefined) return undefined;
  const kind = PLAN_PAYER_KIND[payer];

  return subscriptionId !== undefined
    ? subscriptions.find((one) => one.id === subscriptionId && one.kind === kind)
    : next
      ? subscriptions
          .filter((one) => one.kind === kind)
          .toSorted((a, b) => a.position - b.position)
          .find(
            (one) =>
              one.status === PROVIDER_KEY_STATUS.VERIFIED ||
              one.status === PROVIDER_KEY_STATUS.UNVERIFIED,
          )
      : undefined;
}

export function planNameOf(plan: SubscriptionKeySummary | undefined): string | undefined {
  return plan?.label ?? plan?.email;
}

export function apiKeyWords(provider: ModelProvider): string {
  return HARNESS_SPEC[harnessOfProvider(provider)].keyName;
}

const ANY_API_KEY = "API key";

const PRICED_PAYERS: ReadonlySet<AgentPayer> = new Set([AGENT_PAYER.API_KEY, AGENT_PAYER.APP]);

export const PAYER_MARK = {
  PLAN: "plan",
  KEY: "key",
  MAC: "mac",
} as const;

export type PayerMark = (typeof PAYER_MARK)[keyof typeof PAYER_MARK];

export interface PayerParts {
  readonly mark: PayerMark;
  readonly owned: boolean;
  readonly words: string;
  readonly masked: boolean;
}

export function agentPayerParts(
  payer: AgentPayer | undefined,
  provider: ModelProvider | undefined,
  costUsd: number | undefined,
  planName?: string | undefined,
): PayerParts | undefined {
  if (payer === undefined) return undefined;

  const plan =
    payer === AGENT_PAYER.API_KEY
      ? provider === undefined
        ? ANY_API_KEY
        : apiKeyWords(provider)
      : PAYER_WORDS[payer];

  const named = planPayer(payer) && planName !== undefined ? `${plan} (${planName})` : plan;

  const words =
    PRICED_PAYERS.has(payer) && costUsd !== undefined
      ? `${named}${LINE_SEPARATOR}${formatUsd(costUsd)} so far`
      : named;

  const mark = planPayer(payer)
    ? PAYER_MARK.PLAN
    : payer === AGENT_PAYER.MAC_SIGN_IN
      ? PAYER_MARK.MAC
      : PAYER_MARK.KEY;

  return { mark, owned: payer !== AGENT_PAYER.APP, words, masked: named !== plan };
}

export function teammateStarter(
  startedBy: DescriptionEditor | undefined,
  readerId: string | undefined,
): string | undefined {
  return teammateRef(startedBy, readerId)?.name;
}

export function teammateRef(
  startedBy: DescriptionEditor | undefined,
  readerId: string | undefined,
): DescriptionEditor | undefined {
  if (startedBy === undefined || readerId === undefined || startedBy.userId === readerId) {
    return undefined;
  }

  return startedBy;
}

export function macOwnerOf(
  startedBy: DescriptionEditor | undefined,
  members: readonly WorkspaceMember[] | undefined,
  readerId: string | undefined,
  former?: readonly FormerMember[] | undefined,
): Actor | undefined {
  if (startedBy === undefined || readerId === undefined) return undefined;

  return personActor(startedBy, members, readerId, former);
}

const ACTOR_STATE_OF_GLYPH = {
  [GLYPH_STATE.WORKING]: ACTOR_STATE.WORKING,
  [GLYPH_STATE.FAILED]: ACTOR_STATE.FAILED,
  [GLYPH_STATE.REST]: ACTOR_STATE.REST,
} as const satisfies Record<GlyphState, ActorState>;

export interface ArchivedByReading {
  readonly words: string;
  readonly reason: string | undefined;
}

const UNNAMED_ARCHIVER = "another agent";

export function archivedByReading(
  by: AgentArchivedBy,
  readerId: string | undefined,
): ArchivedByReading {
  const member =
    by.member === undefined ? undefined : by.member.userId === readerId ? "you" : by.member.name;

  const forMember = member === undefined ? "" : ` for ${member}`;

  const archiver =
    by.by === AGENT_ARCHIVER.MEMBER
      ? member
      : by.by === AGENT_ARCHIVER.APP
        ? `${PRODUCT_NAME}${forMember}`
        : `${by.agent?.name || UNNAMED_ARCHIVER}${forMember}`;

  const archived = by.withTask === true ? "Archived with its task" : "Archived";

  return {
    words: archiver === undefined ? archived : `${archived} by ${archiver}`,
    reason: by.reason,
  };
}

export function subagentActor(model: string | undefined, state: GlyphState, name: string): Actor {
  return {
    kind: ACTOR_KIND.AGENT,
    name,
    provider: model === undefined ? undefined : providerOf(model),
    state: ACTOR_STATE_OF_GLYPH[state],
  };
}

export function agentActorState(status: AgentStatus): ActorState {
  return ACTOR_STATE_OF_GLYPH[agentGlyphState(status)];
}

export function agentActor(
  agent: {
    readonly model: string;
    readonly status?: AgentStatus | undefined;
    readonly face?: ManagerFace | undefined;
  },
  name: string,
): Extract<Actor, { kind: typeof ACTOR_KIND.AGENT }> {
  return {
    kind: ACTOR_KIND.AGENT,
    name,
    provider: providerOf(agent.model),
    state:
      agent.status === undefined
        ? ACTOR_STATE.REST
        : ACTOR_STATE_OF_GLYPH[agentGlyphState(agent.status)],
    ...(agent.face === undefined ? undefined : { face: agent.face }),
  };
}

export function lineSender(
  sentBy: AgentSender | undefined,
  readerId: string | undefined,
  members: readonly WorkspaceMember[] | undefined,
  former?: readonly FormerMember[] | undefined,
): Actor | undefined {
  if (sentBy === undefined) return undefined;

  if (sentBy.userId !== undefined && (readerId === undefined || sentBy.userId === readerId)) {
    return undefined;
  }

  if (sentBy.agent === true) {
    return {
      kind: ACTOR_KIND.AGENT,
      name: sentBy.name,
      ...(sentBy.agentId === undefined ? undefined : { agentId: sentBy.agentId }),
      provider: sentBy.model === undefined ? undefined : providerOf(sentBy.model),
      state: ACTOR_STATE.REST,
    };
  }

  switch (sentBy.kind) {
    case AGENT_SENDER.APP:
      return APP_ACTOR;
    case AGENT_SENDER.AUTOMATION:
      return {
        kind: ACTOR_KIND.AUTOMATION,
        ...(sentBy.automationId === undefined ? undefined : { automationId: sentBy.automationId }),
        name: sentBy.name,
        state: ACTOR_STATE.REST,
      };
    case AGENT_SENDER.GITHUB:
      return githubLoginActor(sentBy.name);
    case AGENT_SENDER.FORMER:
      return { kind: ACTOR_KIND.SOMEONE, reason: SOMEONE_REASON.FORMER };
    case AGENT_SENDER.MEMBER:
    case undefined:
      return sentBy.userId === undefined
        ? { kind: ACTOR_KIND.SOMEONE, reason: SOMEONE_REASON.UNNAMED, name: sentBy.name }
        : personActor({ userId: sentBy.userId, name: sentBy.name }, members, readerId, former);
  }
}

export function messageSender(
  message: AgentTranscriptMessage,
  readerId: string | undefined,
  members: readonly WorkspaceMember[] | undefined,
  former?: readonly FormerMember[] | undefined,
): Actor | undefined {
  const sender = lineSender(message.sentBy, readerId, members, former);
  const avatarUrl = githubLineOf(message)?.by_avatar;

  return sender?.kind === ACTOR_KIND.GITHUB && avatarUrl !== undefined
    ? { ...sender, avatarUrl }
    : sender;
}

export function refusedAtLimit(cause: unknown): boolean {
  return (
    Predicate.hasProperty(cause, "failure") &&
    cause.failure === AGENT_CALL_FAILURE.AGENT_PLAN_LIMIT_REACHED
  );
}

export function offersStop(agent: Pick<AgentSummary, "status" | "stoppable">): boolean {
  return turnUnderWay(agent);
}

export function turnUnderWay(agent: Pick<AgentSummary, "status" | "stoppable">): boolean {
  return agent.status === AGENT_STATUS.RUNNING && agent.stoppable !== false;
}

export const START_NEEDS_TASK = "Open a task to start an agent";

export const UNHEARD_OFFLINE = {
  BESIDE_RETRY: "You're offline.",
  ALONE: "You're offline. Try again once you're back online.",
} as const;

export const ARCHIVED_AGENT_WORDS = {
  NOTE: "This agent is archived.",
  UNARCHIVE: "Unarchive",
} as const;

const BOX_RETIRED = "This agent has ended.";

export const CONTINUED_IN = "Continued in";

export function endLineOffersOtherModel(input: {
  readonly status: AgentStatus;
  readonly endReason: FailureReason;
  readonly failure: AgentFailure | undefined;
  readonly continued: boolean;
  readonly boxClosed: boolean;
}): boolean {
  if (!endLineContinues(input.status, input.endReason)) return false;

  return !input.continued && !input.boxClosed && input.failure === AGENT_FAILURE.REFUSAL;
}

export const START_FAILED_AWAY = "The agent could not be started.";

export const RETRY_FAILED = "The message could not be sent again.";

export const RENAME_FAILED = "The agent could not be renamed. Try again.";

export const SERVERS_FAILED = "The agent's MCP servers could not be changed. Try again.";

const ARCHIVED_WORDS = {
  done: "Agent archived",
  named: "Archived",
  refused: "The agent could not be archived. Try again.",
} as const;

const UNARCHIVED_WORDS = {
  done: "Agent unarchived",
  named: "Unarchived",
  refused: "The agent could not be unarchived. Try again.",
} as const;

export function archiveWords(archived: boolean): {
  readonly done: string;
  readonly named: string;
  readonly refused: string;
} {
  return archived ? ARCHIVED_WORDS : UNARCHIVED_WORDS;
}

export function archivedManyWords(count: number, archived: boolean): string {
  if (count === 1) return archiveWords(archived).done;

  return `${countWords(count, TERM.AGENT)} ${archived ? "archived" : "unarchived"}`;
}

export interface ConnectFailure {
  readonly reason: typeof FAILURE_REASON.CONNECT_AGENTS;
  readonly text: string;
  readonly provider: ModelProvider;
}

const CONNECT_CREDENTIALS = {
  [MODEL_PROVIDER.ANTHROPIC]: "a Claude plan or an Anthropic API key",
  [MODEL_PROVIDER.OPENAI]: "a Codex plan or an OpenAI API key",
  [MODEL_PROVIDER.CURSOR]: "a Cursor API key",
  [MODEL_PROVIDER.GOOGLE]: "a Gemini API key",
} as const satisfies Record<ModelProvider, string>;

export function modelConnectFailure(model: CatalogModel): ConnectFailure | undefined {
  if (model.credentialMissing !== true) return undefined;

  return {
    reason: FAILURE_REASON.CONNECT_AGENTS,
    text: `${modelLabel(model.id, [model])} cannot run until you connect ${CONNECT_CREDENTIALS[model.provider]}.`,
    provider: model.provider,
  };
}

export function modelConnectWords(model: CatalogModel): string | undefined {
  const connect = modelConnectFailure(model);

  return connect === undefined ? undefined : remedyLabel(connect);
}

export function modelsRunOn(
  read: readonly CatalogModel[] | undefined,
  device: Pick<MacOffer, "providers"> | undefined,
  geminiOn: boolean,
): readonly CatalogModel[] | undefined {
  const models = read === undefined ? undefined : modelsInWorkspace(read, geminiOn);

  if (models === undefined || device === undefined) return models;

  const runsThere = (model: CatalogModel) =>
    model.credentialMissing === true && device.providers.includes(model.provider);

  if (!models.some(runsThere)) return models;

  return models.map((model) => (runsThere(model) ? { ...model, credentialMissing: false } : model));
}

export function unrunnableChoice(
  models: readonly CatalogModel[],
  choice: ModelChoice,
): ConnectFailure | undefined {
  return unrunnableModel(models, choice.model);
}

export function unrunnableModel(
  models: readonly CatalogModel[],
  modelId: string,
): ConnectFailure | undefined {
  const { base } = readModelChoice(models, modelId);
  const model = models.find((each) => each.id === base);

  return model === undefined ? undefined : modelConnectFailure(model);
}

const START_PLAN_INELIGIBLE = {
  INLINE: "Your plan isn't eligible to run this agent. Choose your API key.",
  ALONE:
    "Your plan isn't eligible to run this agent. Choose your API key in Settings to start one.",
} as const;

/** The one way a signed-out plan is said, naming its provider's plan where the payer is known. */
function planSignedOutWords(payer: AgentPayer | undefined, purpose = ""): string {
  const plan = planPayer(payer) ? PAYER_WORDS[payer] : "plan";

  return `Your ${plan} is signed out. Connect it again in Settings${purpose}.`;
}

function startPlanRefusal(failure: AgentCallFailure): string {
  return failure === AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT
    ? planSignedOutWords(undefined)
    : START_PLAN_INELIGIBLE.INLINE;
}

function startPlanRefusalAlone(failure: AgentCallFailure): string {
  return failure === AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT
    ? planSignedOutWords(undefined, " to start an agent")
    : START_PLAN_INELIGIBLE.ALONE;
}

const KEY_UNREADABLE_NOTE = "Your saved API key can't be read. Save it again.";

function settingsFailure(
  refused: RefusedCall,
  action: (typeof ACTION)[keyof typeof ACTION],
): Failure | undefined {
  switch (refused.failure) {
    case AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING:
      return credentialMissingFailure(refused, action);
    case AGENT_CALL_FAILURE.AGENT_API_KEY_UNREADABLE:
      return { reason: FAILURE_REASON.CONNECT_AGENTS, text: KEY_UNREADABLE_NOTE };
    case AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT:
    case AGENT_CALL_FAILURE.AGENT_PLAN_INELIGIBLE:
      return action === ACTION.START
        ? { reason: FAILURE_REASON.CONNECT_AGENTS, text: startPlanRefusal(refused.failure) }
        : undefined;
    default:
      return undefined;
  }
}

function credentialMissingFailure(
  refused: RefusedCall,
  action: (typeof ACTION)[keyof typeof ACTION],
): Failure {
  return {
    reason: FAILURE_REASON.CONNECT_AGENTS,
    text: credentialMissingWords(refused.provider, action),
    provider: refused.provider,
  };
}

export function paidByOf(
  payer: AgentPayer | undefined,
  usage: AgentUsage | undefined,
  runtime: AgentRuntime | undefined,
): AgentPayer | undefined {
  return payer ?? usage?.payer ?? planPayerOf(runtime);
}

export function planPayerOf(runtime: AgentRuntime | undefined): AgentPayer | undefined {
  return runtime === undefined || runtime === AGENT_RUNTIME.RETIRED
    ? undefined
    : planPayerOfHarness(runtime);
}

function limitResetsWords(resetsAt: number): string {
  return `${LIMIT_REACHED_WORDS} · Resets ${dayAndTimeText(resetsAt)}`;
}

function planRefusalWords(refused: RefusedCall, payer: AgentPayer | undefined): string | undefined {
  if (refused.failure === AGENT_CALL_FAILURE.AGENT_PLAN_LIMIT_REACHED) {
    return refused.resetsAt === undefined ? undefined : limitResetsWords(refused.resetsAt);
  }

  if (refused.failure === AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT && planPayer(payer)) {
    return planSignedOutWords(payer);
  }

  return undefined;
}

function billingFailure(refused: RefusedCall, taskId: string | null): Failure {
  const text = billingRequiredWords(refused.billingRefusal, refused.billingManager);

  if (refused.billingManager !== true || taskId === null) return callFailure(text);

  return {
    reason:
      refused.billingRefusal === BILLING_REFUSAL.BLOCKED
        ? FAILURE_REASON.MANAGE_BILLING
        : FAILURE_REASON.SET_UP_BILLING,
    text,
    taskId,
  };
}

export function startFailureNote(
  refused: RefusedCall,
  taskId: string | null,
  device?: RefusingDevice,
): Failure {
  if (refused.failure === AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE) {
    return unreachedFailure(refused.unreached, taskId);
  }

  if (refused.failure === AGENT_CALL_FAILURE.LOCAL_AGENT_REFUSED) {
    return callFailure(
      localAgentRefusalWords(refused.localAgentRefusal, refused.refusedDevice ?? device),
    );
  }

  if (refused.failure === AGENT_CALL_FAILURE.BILLING_REQUIRED) {
    return billingFailure(refused, taskId);
  }

  return (
    settingsFailure(refused, ACTION.START) ??
    callFailure(planRefusalWords(refused, undefined) ?? startFailureWords(refused.failure))
  );
}

export function continueFailureNote(refused: RefusedCall, taskId: string | null): Failure {
  const note = startFailureNote(refused, taskId);

  switch (refused.failure) {
    case AGENT_CALL_FAILURE.AGENT_API_KEY_UNREADABLE:
      return { ...note, text: keyUnreadableWords(ACTION.START) };
    case AGENT_CALL_FAILURE.AGENT_PLAN_SIGNED_OUT:
    case AGENT_CALL_FAILURE.AGENT_PLAN_INELIGIBLE:
      return { ...note, text: startPlanRefusalAlone(refused.failure) };
    default:
      return note;
  }
}

function callFailure(text: string): Failure {
  return { reason: FAILURE_REASON.OTHER, text };
}

function unreachedFailure(
  unreached: RepositoryUnreached | undefined,
  taskId: string | null,
): Failure {
  if (unreached?.reason === REPOSITORY_UNREACHED.NOT_SELECTED) {
    return {
      reason: FAILURE_REASON.ADD_REPOSITORY,
      text: `${PRODUCT_NAME}'s GitHub App doesn't have access to ${unreached.repository}.`,
      repository: unreached.repository,
      settingsUrl: unreached.settingsUrl,
    };
  }

  if (unreached?.reason === REPOSITORY_UNREACHED.TOKEN_INVALID) {
    return { reason: FAILURE_REASON.GITHUB_TOKEN, text: "Your GitHub token was refused." };
  }

  if (unreached?.reason === REPOSITORY_UNREACHED.TOKEN_SSO) {
    const [organization = unreached.repository] = unreached.repository.split("/");

    return {
      reason: FAILURE_REASON.AUTHORIZE_TOKEN,
      text: `Your GitHub token isn't authorized for ${organization}'s SAML SSO.`,
      organization,
      authorizeUrl: unreached.authorizeUrl,
    };
  }

  if (unreached?.reason === REPOSITORY_UNREACHED.NO_TOKEN) {
    return {
      reason: FAILURE_REASON.GITHUB_TOKEN,
      text: "Your saved GitHub token could not be opened.",
    };
  }

  if (unreached?.reason === REPOSITORY_UNREACHED.TOKEN_NO_ACCESS) {
    return {
      reason: FAILURE_REASON.GITHUB_TOKEN,
      text: `Your GitHub token cannot access ${unreached.repository}. Check the repository still exists under that name, or ask its owner to give your GitHub account access.`,
    };
  }

  if (unreached?.reason === REPOSITORY_UNREACHED.TOKEN_CANNOT_PUSH) {
    return {
      reason: FAILURE_REASON.GITHUB_TOKEN,
      text: `Your GitHub token cannot push to ${unreached.repository}. Ask its owner to give your GitHub account write access.`,
    };
  }

  if (unreached === undefined || taskId === null) {
    return callFailure(SHARED_FAILURE_NOTE[AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE]);
  }

  const { repository } = unreached;

  switch (unreached.reason) {
    case REPOSITORY_UNREACHED.NOT_CONNECTED:
      return {
        reason: FAILURE_REASON.CONNECT_GITHUB,
        text: `This workspace isn't connected to GitHub, so ${PRODUCT_NAME} cannot reach ${repository}.`,
        taskId: taskId,
      };
    case REPOSITORY_UNREACHED.CONNECTION_LAPSED:
      return {
        reason: FAILURE_REASON.RECONNECT_GITHUB,
        text: `This workspace's GitHub connection was removed or suspended, so ${PRODUCT_NAME} cannot reach ${repository}.`,
        taskId: taskId,
      };
    case REPOSITORY_UNREACHED.OTHER_OWNER:
      return {
        reason: FAILURE_REASON.CHOOSE_REPOSITORY,
        text:
          unreached.connectedTo === undefined
            ? `${repository} isn't under the GitHub account this workspace is connected to.`
            : `${repository} isn't under ${unreached.connectedTo}, the GitHub account this workspace is connected to.`,
        taskId: taskId,
      };
    case REPOSITORY_UNREACHED.GONE:
      return {
        reason: FAILURE_REASON.CHOOSE_REPOSITORY,
        text: `${repository} was renamed, transferred, or deleted on GitHub.`,
        taskId: taskId,
      };
    case REPOSITORY_UNREACHED.UNCHECKED:
      return {
        reason: FAILURE_REASON.CHOOSE_REPOSITORY,
        text: `${repository} is unchecked in this workspace's GitHub repositories, so ${PRODUCT_NAME} cannot reach it.`,
        taskId: taskId,
      };
    case REPOSITORY_UNREACHED.OTHER_WORKSPACE:
      return {
        reason: FAILURE_REASON.MOVE_TASK,
        text: `${repository} is connected to ${unreached.workspace.name}, not this workspace.`,
        taskId: taskId,
        workspace: unreached.workspace,
      };
  }
}

function starterKeyWords(failure: AgentCallFailure, starter: string): string | undefined {
  if (failure === AGENT_CALL_FAILURE.AGENT_API_KEY_UNREADABLE) {
    return `${starter}'s saved API key can't be read. They save it again in Settings to unblock this agent.`;
  }

  if (failure === AGENT_CALL_FAILURE.AGENT_CREDENTIAL_MISSING) {
    return `${starter} has no plan or API key connected for this agent. They connect one in Settings to unblock it.`;
  }

  return undefined;
}

export function messageFailureNote(
  refused: RefusedCall,
  taskId: string | null,
  payer?: AgentPayer | undefined,
  starter?: string | undefined,
): Failure {
  if (refused.failure === AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE) {
    return unreachedFailure(refused.unreached, taskId);
  }

  if (refused.failure === AGENT_CALL_FAILURE.AGENT_RETIRED) return callFailure(BOX_RETIRED);

  if (refused.failure === AGENT_CALL_FAILURE.DEVICE_REMOVED) return callFailure(HOST_REMOVED);

  if (refused.failure === AGENT_CALL_FAILURE.LOCAL_AGENT_REFUSED) {
    const refusal = refused.localAgentRefusal ?? LOCAL_AGENT_REFUSAL.MAC_AWAY;

    return callFailure(
      refusal === LOCAL_AGENT_REFUSAL.MAC_AWAY
        ? deviceAwayWords(refused.refusedDevice)
        : localAgentRefusalWords(refusal, refused.refusedDevice),
    );
  }

  const theirs = starter === undefined ? undefined : starterKeyWords(refused.failure, starter);

  if (theirs !== undefined) return callFailure(theirs);

  return (
    settingsFailure(refused, ACTION.MESSAGE) ??
    callFailure(planRefusalWords(refused, payer) ?? messageNoteWords(refused.failure))
  );
}

export function noteWhileOffline<Note extends Failure & { readonly cause?: unknown }>(
  note: Note | undefined,
  connected: boolean,
): Note | undefined {
  if (connected || note === undefined) return note;
  const { cause } = note;

  const unheard =
    Predicate.hasProperty(cause, "failure") && cause.failure === AGENT_CALL_FAILURE.UNANSWERED;

  return unheard ? { ...note, text: UNHEARD_OFFLINE.BESIDE_RETRY } : note;
}

function messageNoteWords(failure: AgentCallFailure): string {
  switch (failure) {
    case AGENT_CALL_FAILURE.NO_REPOSITORY:
    case AGENT_CALL_FAILURE.INVALID_CHOICE:
    case AGENT_CALL_FAILURE.OPENAI_KEY_MISSING:
      return MESSAGE_NOT_SENT;
    case AGENT_CALL_FAILURE.GITHUB_UNANSWERED:
      return SHARED_FAILURE_NOTE[failure];
    case AGENT_CALL_FAILURE.UNANSWERED:
      return NOT_HEARD_BACK;
    default:
      return messageFailureWords(failure);
  }
}

export function closesComposer(failure: AgentCallFailure): boolean {
  return (
    failure === AGENT_CALL_FAILURE.AGENT_RETIRED || failure === AGENT_CALL_FAILURE.DEVICE_REMOVED
  );
}

export { agentName, modelLabel, providerOf };

export const MODELS_READ_FAILED = readFailedWords("the models");

export const FAST_ACCESS_URL = "https://claude.com/fast-mode";

const CHOICE_WORD_SEPARATOR = " ";

function choiceDetail(effort: string, speed: ModelSpeed, standardTokens?: number): string {
  const words = effort === NO_EFFORT ? [] : [effortLabel(effort)];

  if (speed !== MODEL_SPEED.STANDARD) words.push(SPEED_WORD[speed]);

  if (standardTokens !== undefined) words.push(windowLabel(standardTokens));

  return words.join(CHOICE_WORD_SEPARATOR);
}

export const CONTEXT_WORD = "Context";

const WINDOW_CUT = { THOUSAND: 1_000, TENTH_OF_A_MILLION: 100_000, MILLION: 1_000_000 } as const;

export function windowLabel(tokens: number): string {
  const step = tokens >= WINDOW_CUT.MILLION ? WINDOW_CUT.TENTH_OF_A_MILLION : WINDOW_CUT.THOUSAND;

  return formatCompact(Math.floor(tokens / step) * step);
}

function factorLabel(factor: number): string {
  return `${Number(factor.toFixed(2))}×`;
}

export function longWindowNote(windows: ContextWindows): string {
  const past = `On ${windowLabel(windows.longTokens)}, prompts over ${windowLabel(windows.standardTokens)} tokens cost`;
  const parts: string[] = [];

  if (windows.longInputPriceFactor !== undefined)
    parts.push(`${factorLabel(windows.longInputPriceFactor)} for input`);

  if (windows.longOutputPriceFactor !== undefined)
    parts.push(`${factorLabel(windows.longOutputPriceFactor)} for output`);

  return parts.length === 0 ? `${past} more.` : `${past} ${andList(parts)}.`;
}

export interface ChoiceWords {
  readonly model: string;
  readonly detail: string;
}

export function choiceWords(choice: ModelChoice, models: readonly CatalogModel[]): ChoiceWords {
  const read = readModelChoice(models, choice.model);

  const standard =
    windowOf(models, choice) === CONTEXT_WINDOW.STANDARD
      ? contextWindowsOf(models, choice.model)?.standardTokens
      : undefined;

  return {
    model: modelLabel(read.base, models),
    detail: choiceDetail(choice.effort, read.speed, standard),
  };
}

export function choiceLabel(choice: ModelChoice, models: readonly CatalogModel[]): string {
  const words = choiceWords(choice, models);

  return `${words.model}${CHOICE_WORD_SEPARATOR}${words.detail}`;
}

export type AgentRun = Pick<AgentSummary, "status" | "runStartedAt">;

export const WORKING_PHASE = {
  REWINDING: "rewinding",
  STARTING: "starting",
  WORKING: "working",
  STOPPING: "stopping",
  WAITING: "waiting",
} as const;

export type WorkingPhase = (typeof WORKING_PHASE)[keyof typeof WORKING_PHASE];

const WORKING_PHASE_WORDS = {
  [WORKING_PHASE.REWINDING]: "Rewinding…",
  [WORKING_PHASE.STARTING]: "Starting…",
  [WORKING_PHASE.WORKING]: "Working…",
  [WORKING_PHASE.STOPPING]: "Stopping…",
  [WORKING_PHASE.WAITING]: "Waiting for your usage limit to reset…",
} as const satisfies Record<WorkingPhase, string>;

export function workingLineWords(
  phase: WorkingPhase,
  waitsUntil?: number,
  now: number = Date.now(),
): string {
  if (phase !== WORKING_PHASE.WAITING || waitsUntil === undefined)
    return WORKING_PHASE_WORDS[phase];

  return `Waiting for your usage limit to reset at ${dueText(waitsUntil, now)}`;
}

export interface TabTurn {
  readonly turnId: string | undefined;
  readonly working: boolean;
  readonly drawsLine: boolean;
  readonly phase: WorkingPhase;
  readonly waitsUntil: number | undefined;
  readonly status: AgentStatus;
  readonly failure: AgentFailure | undefined;
}

export interface TabSends {
  readonly turn: AgentTurn | undefined;
  readonly unanswered: boolean;
  readonly rewinding: boolean;
}

export function tabTurnOf(agent: Pick<AgentSummary, "status" | "turn">, sends: TabSends): TabTurn {
  const turn = newerTurn(agent.turn, sends.turn);
  const open = turn === undefined ? agentStillWriting(agent.status) : turnOpen(turn);

  const status =
    turn === undefined
      ? agent.status
      : turnAgentStatus({ status: turn.status, cancelRequested: turn.stopAsked === true });

  return {
    turnId: turn?.id,
    working: open || sends.unanswered || sends.rewinding,
    drawsLine: open || sends.rewinding,
    phase: workingPhaseOf(turn, open, sends.rewinding),
    waitsUntil: open ? turn?.waitsUntil : undefined,
    status,
    failure: settledFailure({ status, turn }),
  };
}

function workingPhaseOf(
  turn: AgentTurn | undefined,
  open: boolean,
  rewinding: boolean,
): WorkingPhase {
  if (rewinding) return WORKING_PHASE.REWINDING;

  if (turn === undefined || !open) return WORKING_PHASE.STARTING;

  if (turn.stopAsked === true) return WORKING_PHASE.STOPPING;

  if (turn.waitsUntil !== undefined) return WORKING_PHASE.WAITING;

  return turn.status === TURN_STATUS.QUEUED ? WORKING_PHASE.STARTING : WORKING_PHASE.WORKING;
}

export function workerWorkingPhase(status: AgentStatus): WorkingPhase {
  return status === AGENT_STATUS.STARTING ? WORKING_PHASE.STARTING : WORKING_PHASE.WORKING;
}

export function agentWorkingSince(lines: readonly AgentTranscriptMessage[]): number | undefined {
  const at = lines.findLastIndex(isAgentTurn);
  const journal = lines[at];

  const opens = (line: AgentTranscriptMessage) =>
    opensTurn(line) && line.arrivedIn === undefined && line.sentAt !== undefined;

  if (journal === undefined || journal.finishedAt !== undefined) {
    return lines.slice(at + 1).find(opens)?.sentAt;
  }

  const before = lines.slice(0, at).findLastIndex(isAgentTurn);

  return lines.slice(before + 1, at).find(opens)?.sentAt ?? journal.startedAt;
}

const REPLY_LEAD_WORDS = 24;

const SENTENCE_END = /[.!?](?=\s|$)/u;

export function finishedReplyLead(
  messages: readonly AgentTranscriptMessage[],
): { readonly messageId: string; readonly lead: string } | undefined {
  const reply = messages.findLast(isAgentTurn);

  if (reply === undefined) return undefined;
  const parts = agentParts(reply);
  const lastCall = parts.findLastIndex((part) => part.kind === AGENT_PART.TOOL);
  const last = parts.slice(lastCall + 1).findLast((part) => part.kind === AGENT_PART.TEXT);
  const said = endTurnSummary(parts) ?? (last?.kind === AGENT_PART.TEXT ? last.text : "");
  const words = plainWords(said);

  if (words === "") return undefined;
  const end = SENTENCE_END.exec(words);
  const sentence = end === null ? words : words.slice(0, end.index + 1);
  const cut = sentence.split(/\s+/u);

  const lead =
    cut.length <= REPLY_LEAD_WORDS ? sentence : `${cut.slice(0, REPLY_LEAD_WORDS).join(" ")}…`;

  return { messageId: reply.id, lead };
}

export const SENT_LINE_STATE = {
  PENDING: "pending",
  FAILED: "failed",
  UNDELIVERED: "undelivered",
} as const;

type SentLineState = (typeof SENT_LINE_STATE)[keyof typeof SENT_LINE_STATE];

export interface SentLine {
  readonly id: string;
  readonly clientKey: string;
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly steers: boolean;
  readonly sentAt: number;
  readonly state: SentLineState;
  readonly rewinds?: string | undefined;
  readonly rewound?: boolean | undefined;
  readonly restoresFiles?: boolean | undefined;
  readonly comment?: MessageComment | undefined;
}

export function transcriptRowKey(message: AgentTranscriptMessage): string {
  return message.role === MESSAGE_ROLE.USER ? (message.clientId ?? message.id) : message.id;
}

function sentLineMessage(line: SentLine): AgentTranscriptMessage {
  const files = line.attachments.map((file) => ({
    type: "file",
    mediaType: file.mediaType,
    filename: file.name,
    url: `data:${file.mediaType};base64,${file.data}`,
  }));

  return {
    id: line.id,
    role: MESSAGE_ROLE.USER,
    parts: [{ type: AGENT_PART.TEXT, text: line.text }, ...files],
    sentAt: line.sentAt,
    ...(line.comment === undefined
      ? undefined
      : {
          metadata: {
            channel: MESSAGE_CHANNEL.COMMENT,
            thread_id: line.clientKey,
            page_title: line.comment.title,
            words: line.comment.words,
          },
        }),
  };
}

export function agentLines(
  messages: readonly AgentTranscriptMessage[],
  sent: readonly SentLine[],
): readonly AgentTranscriptMessage[] {
  return [...messages, ...sent.map(sentLineMessage)];
}

const BARE_SHELL_WORD = /^[\w./-]+$/u;

function shellWord(word: string): string {
  return BARE_SHELL_WORD.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;
}

export function checkoutCommand(branch: string): string {
  const name = shellWord(branch);

  return `git fetch origin ${name} && git switch ${name}`;
}

type DockedPullRequestParts = Pick<
  AgentPullRequest,
  "number" | "title" | "state" | "checks" | "additions" | "deletions" | "queued"
> & { readonly url: string };

export interface DockedPullRequest {
  readonly pullRequest: DockedPullRequestParts;
  readonly branch: string | null;
  readonly current: boolean;
}

export function dockedPullRequests(
  published: AgentPullRequestAnswer | undefined,
  lines: readonly TaskPullRequestLine[],
  agentId: string,
): readonly DockedPullRequest[] {
  const current = published?.pullRequest ?? null;

  const own: DockedPullRequest[] =
    current === null || published === undefined
      ? []
      : [{ pullRequest: current, branch: published.branch, current: true }];

  const others = lines.flatMap((line): DockedPullRequest[] => {
    const { url } = line;

    if (line.agentId !== agentId || url === undefined || url === current?.url) return [];

    return [{ pullRequest: { ...line, url }, branch: null, current: false }];
  });

  return inPullRequestOrder([...own, ...others], (each) => each.pullRequest);
}

export function pullRequestNumberLabel(pullRequest: Pick<AgentPullRequest, "number">): string {
  return `#${pullRequest.number}`;
}

export function pullRequestStateWord(
  pullRequest: Pick<AgentPullRequest, "state" | "queued">,
): string | undefined {
  const { state } = pullRequest;

  if (state !== PULL_REQUEST_STATE.OPEN) return PULL_REQUEST_STATE_LABEL[state];

  return pullRequest.queued === true ? QUEUED_LABEL : undefined;
}

export function pullRequestStateLabel(
  pullRequest: Pick<AgentPullRequest, "state" | "queued">,
): string {
  return pullRequestStateWord(pullRequest) ?? PULL_REQUEST_STATE_LABEL[pullRequest.state];
}

export function pullRequestPillLabel(
  pullRequest: Pick<AgentPullRequest, "number" | "state">,
): string {
  return `Pull request ${pullRequestNumberLabel(pullRequest)}, ${PULL_REQUEST_STATE_LABEL[pullRequest.state].toLowerCase()}`;
}
