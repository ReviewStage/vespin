import { randomUUID } from "node:crypto";
import {
  type DatabaseServices,
  READ_CONCURRENCY,
  type StoreFailure,
} from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readMemberPreferences } from "@repo/database/models/account-store";
import {
  AGENT_PLACE,
  type AgentMachinePlace,
  agentPlaceOf,
} from "@repo/database/models/agent-place";
import type { AgentRepositoryEntry } from "@repo/database/models/agent-repositories";
import {
  type Agent,
  type AgentIdTaken,
  type AgentPlace,
  type AgentStarted,
  createAgent,
  discardAgent,
  type NewAgentRepository,
  readAgentByKey,
  readChosenIdHolder,
  readNewestAgentPlace,
  taskNamesOf,
} from "@repo/database/models/agent-store";
import type { HandedFile } from "@repo/database/models/attached-file-parts";
import { deviceReachedBy } from "@repo/database/models/device-store";
import { hostMachineOf } from "@repo/database/models/host-sandboxes";
import { hostRemoved } from "@repo/database/models/host-store";
import {
  listAccountProviderKeyRows,
  listWorkspaceProviderKeyRows,
} from "@repo/database/models/provider-key-store";
import { keepRunsOnPick, readRunsOnPick } from "@repo/database/models/runs-on-pick";
import {
  assignUnassignedTaskCommitted,
  beginTaskWorkCommitted,
  readTask,
  type StoredTask,
} from "@repo/database/models/task-store";
import { isWorkspaceMember, readAccountName } from "@repo/database/models/workspace-store";
import { listWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import {
  automationLineMetadata,
  type ConversationTarget,
  type LineSender,
  storeWriter,
} from "@repo/database/models/writer";
import { ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import type {
  StoredArchive,
  StoredAutomationOrigin,
  StoredStartedFrom,
} from "@repo/database/schemas/agent";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import { CONTINUED_ARCHIVE_REASON } from "@repo/features/agent-continue-model";
import {
  firstMessageText,
  type NoteFiles,
  type Replay,
  START_NOTE_HEADING,
  type StartNoteHeading,
} from "@repo/features/agent-replay";
import {
  AGENT_ARCHIVER,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_SOURCE,
  type AgentAttachment,
  type AgentKind,
  type AgentMachineKind,
  type AgentRunsOnRequest,
  type AgentSource,
  type AgentStartFrom,
  type AgentStartRequest,
  type AgentSummary,
  inlineAttachmentsOf,
  isUploadedAttachment,
  LOCAL_AGENT_REFUSAL,
} from "@repo/features/agent-wire";
import { descriptionMarkdown } from "@repo/features/description-markdown";
import type { DeviceVmsUnavailable } from "@repo/features/device-agent-wire";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { HARNESS_SPEC, harnessOfProvider } from "@repo/features/harness-spec";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ManagerTemplate } from "@repo/features/manager-templates";
import { withoutPersistent } from "@repo/features/model-effort";
import { automationRun } from "@repo/features/model-label";
import {
  agentFallbackChoice,
  connectedDefaultChoice,
  defaultChoiceIn,
  MODEL_PROVIDER,
  type ModelChoice,
  type ModelProvider,
} from "@repo/features/models-wire";
import type { Task } from "@repo/features/task-wire";
import { bothInOrder, causeKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import {
  type AwaitingLineMetadata,
  MESSAGE_CHANNEL,
  SANDBOX_PROVIDER,
  type SandboxProviderKey,
  type SlackLineMetadata,
  START_LINE_BRIEF,
  sameRepository,
} from "@repo/wire";
import { Cause, Effect, Option, Predicate, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { SqlClient } from "effect/sql";
import { API_KEY_LOOKUP, type ApiKeyLookup } from "../../accounts/own-api-key.js";
import { cloudStartGate } from "../../billing/billing-gate.js";
import {
  recordServerEvent,
  SERVER_AGENT_START_FAILURE,
  SERVER_AGENT_STARTER,
  SERVER_EVENT,
  SERVER_HOST_VMS_UNREPORTED,
  type ServerAgentStarter,
  type ServerAgentStartFailure,
} from "../../events/server-events.js";
import { GitHubApp } from "../../github/github-app.js";
import { githubReachOrRefusal } from "../../github/github-refusal.js";
import { readBranchHead } from "../../github/repository-file.js";
import { workspaceRepository } from "../../github/workspace-repository.js";
import {
  credentialMissing,
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  localAgentRefused,
} from "../../http/http-effect.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { agentSpansAnnotated } from "../../observability/sentry.js";
import { CursorModelCatalog, withCursorModels } from "../../providers/cursor-models.js";
import { geminiChoiceTaken } from "../../providers/gemini-models.js";
import {
  choiceRefusedFor,
  currentChoiceOf,
  ModelCatalog,
  type ModelChoiceRefused,
  type OfferedModel,
  offeredToAccount,
  providerModelOf,
  signInRefusalOf,
  validateModelChoice,
} from "../../providers/model-catalog.js";
import { macWorktreesFolder } from "../machine/device-machine.js";
import { runsInSandbox, type SandboxedAgent } from "../machine/in-sandbox.js";
import { mentionedServers } from "../mentioned-context.js";
import { readMentioned } from "../mentioned-reads.js";
import { startingCwd } from "../repository-folder.js";
import {
  type AgentSessions,
  RUNTIME_REFUSAL,
  SESSION_SEND_OUTCOME,
} from "../sessions/agent-sessions.js";
import { handedFilesOf } from "../uploaded-files.js";
import { connectedRepositories } from "../workspace-drive.js";
import { agentFailureSaid, agentLogIds } from "./agent-log.js";
import {
  type AccountKeyRows,
  AgentApiKeyUnreadable,
  AgentCredentialMissing,
  accountFastOffer,
  agentMachineChoice,
  LocalAgentRefused,
  localAgentRuntimeChoice,
  macProvidersOf,
  markedRunnable,
  modelRuntimeOf,
  type ProviderPayers,
  placedRuntimeChoice,
  providerPayerKinds,
} from "./agent-runtime-choice.js";
import { startBoot } from "./boot.js";
import { DeviceWithoutVms, HOST_VM_FALLBACK } from "./device-vm-fallback.js";
import { fromMessageOfCause, linkCause, type WorkCause } from "./from-message.js";
import type { NativeRuntime } from "./native-runtime.js";
import { startingPermissionMode } from "./permission-mode.js";
import type { SummaryModelOf } from "./replay-summary.js";
import { failedCallRefusal } from "./runtime-sessions.js";
import { managersAgentNote } from "./starter-note.js";
import { agentLineSender } from "./steer.js";
import { summaryOf } from "./stop.js";
import {
  type Inherited,
  inheritedPlaceOf,
  landedInheriting,
  madeInPlace,
  openedTakingOver,
  type ReplayFitter,
  type StartWhere,
  type TakeoverRules,
  takeoverOf,
  takeoverRules,
  type WorkspaceWhere,
  whereOf,
} from "./takeover.js";
import { CODER_TOOL_SET } from "./tool-set.js";

export { placeOfAgent } from "./takeover.js";

export type { StartWhere };

export type StartPlace = StartWhere & {
  readonly prompt: string | undefined;
  readonly note?: string | undefined;
  readonly noteHeading?: StartNoteHeading | undefined;
  readonly from?: AgentStartFrom | undefined;
  readonly blank?: boolean | undefined;
};

export type StartAsk = StartPlace & {
  readonly id?: string | undefined;
  readonly idempotencyKey: string;
  readonly choice: ModelChoice | undefined;
  readonly attachments?: readonly AgentAttachment[] | undefined;
  readonly keptFiles?: KeptFiles | undefined;
  readonly disabledServers?: readonly string[] | undefined;
  readonly automationId?: string | undefined;
  readonly automationOrigin?: StoredAutomationOrigin | undefined;
  readonly automationRunId?: string | undefined;
  readonly startedBy?: Agent | undefined;
  readonly archivesSource?: StoredArchive | undefined;
  readonly startedFor?: Agent | undefined;
  readonly cause?: WorkCause | undefined;
  readonly title?: string | undefined;
  readonly kind?: AgentKind | undefined;
  readonly personalName?: string | null | undefined;
  readonly face?: ManagerFace | undefined;
  readonly managerTemplate?: ManagerTemplate | undefined;
  readonly instructions?: string | undefined;
  readonly privateTo?: readonly string[] | undefined;
  readonly carried?: SlackLineMetadata | undefined;
  readonly summaryModel?: SummaryModelOf | undefined;
  readonly serverWords?: string | undefined;
  readonly repository?: string | null | undefined;
  readonly base?: StartBase | undefined;
  readonly landed?: StoredTask | undefined;
  readonly runsOn?: AgentRunsOnRequest | undefined;
  readonly permissionMode?: AgentPermissionMode | undefined;
  readonly byTool?: boolean | undefined;
  readonly forTeammate?: boolean | undefined;
};

export type AgentAsk = Omit<StartAsk, "taskId" | "workspaceId" | "landed">;

export type KeptFiles = (
  target: ConversationTarget,
) => Effect.Effect<readonly HandedFile[], HostedRefusal, DatabaseServices>;

interface StartBase {
  readonly repository?: string | undefined;
  readonly branch: string;
}

export type StartServices =
  | DatabaseServices
  | HttpClient.HttpClient
  | GitHubApp
  | ModelCatalog
  | SandboxRegistry;

export interface AccountModelChoices {
  readonly offered: readonly OfferedModel[];
  readonly defaultChoice: ModelChoice;
}

export const accountModelChoices = (userId: string, workspaceId: string, persistent = false) =>
  Effect.map(modelChoicesRead(userId, workspaceId, undefined, persistent), (read) => read.choices);

export const accountModelPayers = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  persistent = false,
): Effect.fn.Return<
  {
    readonly choices: AccountModelChoices;
    readonly payers: ReadonlyMap<ModelProvider, ProviderPayers>;
  },
  HostedRefusal,
  DatabaseServices | ModelCatalog
> {
  const { choices, keys } = yield* modelChoicesRead(userId, workspaceId, undefined, persistent);
  const payers = yield* hostedStoreOrUnavailable(providerPayerKinds(userId, workspaceId, keys));

  return { choices, payers };
});

const modelChoicesRead = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  cursorWanted: (stored: ModelChoice | undefined) => boolean = () => true,
  persistent = false,
  lookup: ApiKeyLookup = API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE,
): Effect.fn.Return<
  {
    readonly choices: AccountModelChoices;
    readonly listed: readonly OfferedModel[];
    readonly complete: boolean;
    readonly keys: AccountKeyRows;
    readonly permissionMode: AgentPermissionMode | undefined;
  },
  HostedRefusal,
  DatabaseServices | ModelCatalog
> {
  const catalog = yield* ModelCatalog;

  const readKeys =
    lookup === API_KEY_LOOKUP.ACCOUNT_ONLY
      ? listAccountProviderKeyRows(userId, workspaceId)
      : lookup === API_KEY_LOOKUP.WORKSPACE_ONLY
        ? listWorkspaceProviderKeyRows(workspaceId)
        : Effect.map(
            Effect.all([
              listAccountProviderKeyRows(userId, workspaceId),
              listWorkspaceProviderKeyRows(workspaceId),
            ]),
            ([account, workspace]) => [...account, ...workspace],
          );

  const { preferences, keys, read } = yield* Effect.all(
    {
      preferences: hostedStoreOrUnavailable(
        readMemberPreferences(yield* memberDb(userId), workspaceId),
      ),
      keys: hostedStoreOrUnavailable(readKeys),
      read: catalog.read,
    },
    { concurrency: READ_CONCURRENCY },
  );

  const fastOffer = yield* hostedStoreOrUnavailable(accountFastOffer(userId, workspaceId, keys));

  const cursorRead = cursorWanted(preferences?.agent);

  const cursorModels = cursorRead
    ? yield* (yield* CursorModelCatalog).forAccount(userId, workspaceId)
    : [];

  const accountListed = withCursorModels(offeredToAccount(read, fastOffer), cursorModels);
  const listed = persistent ? accountListed : withoutPersistent(accountListed);

  const offered = yield* hostedStoreOrUnavailable(
    markedRunnable(userId, workspaceId, listed, keys),
  );

  const stored = preferences?.agent;

  return {
    choices: {
      offered,
      defaultChoice:
        stored === undefined
          ? agentFallbackChoice(offered)
          : defaultChoiceIn(offered, currentChoiceOf(listed, stored)),
    },
    listed,
    complete: cursorRead,
    keys,
    permissionMode: preferences?.preferences.agentPermissionMode,
  };
});

export const acceptedAgentChoice = (
  userId: string,
  workspaceId: string,
  named: ModelChoice | undefined,
  persistent = false,
  lookup: ApiKeyLookup = API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE,
) =>
  Effect.map(
    acceptedChoiceRead(userId, workspaceId, named, persistent, lookup),
    (accepted) => accepted.choice,
  );

const acceptedChoiceRead = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  named: ModelChoice | undefined,
  persistent = false,
  lookup: ApiKeyLookup = API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE,
): Effect.fn.Return<
  {
    readonly choice: ModelChoice;
    readonly keys: AccountKeyRows;
    readonly permissionMode: AgentPermissionMode | undefined;
  },
  HostedRefusal | ModelChoiceRefused,
  DatabaseServices | ModelCatalog
> {
  const runsOnCursor = (choice: ModelChoice | undefined) =>
    choice !== undefined && providerModelOf(choice.model)?.provider === MODEL_PROVIDER.CURSOR;

  const first = yield* modelChoicesRead(
    userId,
    workspaceId,
    (stored) => runsOnCursor(named ?? stored),
    persistent,
    lookup,
  );

  const unpaidDefault =
    named === undefined &&
    !first.complete &&
    first.choices.offered.every(
      (model) => model.id !== first.choices.defaultChoice.model || model.credentialMissing === true,
    );

  const read = unpaidDefault
    ? yield* modelChoicesRead(userId, workspaceId, undefined, persistent, lookup)
    : first;

  const { choices, keys, permissionMode } = read;
  const { offered, defaultChoice } = choices;

  const choice = geminiChoiceTaken(
    named === undefined ? defaultChoice : currentChoiceOf(read.listed, named),
  );

  const validated = validateModelChoice(offered, choice);

  if (Result.isSuccess(validated)) {
    return { choice: validated.success, keys, permissionMode };
  }

  const whole = read.complete
    ? read
    : yield* modelChoicesRead(userId, workspaceId, undefined, persistent, lookup);

  return yield* Effect.fail(
    choiceRefusedFor(whole.listed, whole.choices.offered, choice, validated.failure),
  );
});

interface StartLanding {
  readonly workspaceId: string;
  readonly repository: string | null;
  readonly taskRepository: string | null;
  readonly task: Task | undefined;
  readonly mover: string | undefined;
  readonly place: AgentPlace;
  readonly startedFrom: StoredStartedFrom | undefined;
}

const startedUnderId = Effect.fnUntraced(function* (
  userId: string,
  id: string,
  ask: StartAsk,
): Effect.fn.Return<Option.Option<Agent>, HostedRefusal, DatabaseServices> {
  const held = yield* hostedStoreOrUnavailable(readChosenIdHolder(id));

  if (Option.isNone(held)) return held;
  const made = held.value;

  const again =
    made.userId === userId &&
    made.kind === (ask.kind ?? AGENT_KIND.CODER) &&
    made.startedFrom?.agentId === ask.from?.agentId &&
    (yield* madeInPlace(userId, made, ask));

  if (!again) return yield* Effect.fail(HOSTED_REFUSAL.ID_TAKEN);

  return held;
});

function agentCreateRefused(
  failure: StoreFailure | AgentIdTaken,
): Effect.Effect<never, HostedRefusal> {
  if (Predicate.isTagged(failure, "AgentIdTaken")) return Effect.fail(HOSTED_REFUSAL.ID_TAKEN);

  return hostedStoreOrUnavailable(Effect.fail(failure));
}

const confirmedBranch = Effect.fnUntraced(function* (
  workspaceId: string,
  repository: string,
  member: string | undefined,
  branch: string,
): Effect.fn.Return<void, HostedRefusal, DatabaseServices | HttpClient.HttpClient | GitHubApp> {
  const app = yield* GitHubApp;

  const reached = yield* githubReachOrRefusal(
    app.repositoryReadToken(workspaceId, repository, member),
  );

  if (Option.isNone(reached)) return yield* Effect.fail(HOSTED_REFUSAL.REPOSITORY_NOT_REACHABLE);
  const { repository: confirmed, bearer } = reached.value;

  const head = yield* readBranchHead(bearer, confirmed, branch).pipe(
    Effect.mapError(() => HOSTED_REFUSAL.GITHUB_UNANSWERED),
  );

  if (head === undefined) return yield* Effect.fail(HOSTED_REFUSAL.BRANCH_NOT_FOUND);
});

const inheritedBranchOf = Effect.fnUntraced(function* (
  userId: string,
  ask: StartAsk,
  branch: string | null,
  landing: StartLanding,
  member: string | undefined,
): Effect.fn.Return<
  string | undefined,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | GitHubApp
> {
  if (branch === null || landing.repository === null) return undefined;
  const made = yield* hostedStoreOrUnavailable(readAgentByKey(userId, ask.idempotencyKey));

  if (Option.isSome(made)) return branch;

  return yield* confirmedBranch(landing.workspaceId, landing.repository, member, branch).pipe(
    Effect.as<string | undefined>(branch),
    Effect.catch((refusal) =>
      refusal.error === HOSTED_REFUSAL.BRANCH_NOT_FOUND.error
        ? Effect.succeed(undefined)
        : Effect.fail(refusal),
    ),
  );
});

const handedOf = Effect.fnUntraced(function* (
  words: string,
  place: StartPlace,
  fitter: ReplayFitter | undefined,
  noteFiles: NoteFiles | undefined,
) {
  const heading = place.noteHeading ?? START_NOTE_HEADING.DEVELOPER;

  const written = (replayed: Replay | undefined) =>
    firstMessageText(words, replayed, place.note, heading, noteFiles);

  const fitted = fitter === undefined ? undefined : yield* fitter.fit(written);

  return { text: written(fitted?.replay), startedFrom: fitted?.startedFrom };
});

const tasklessLandingOf = Effect.fnUntraced(function* (
  userId: string,
  place: StartPlace & WorkspaceWhere,
  repository: string | null,
  fitter: ReplayFitter | undefined,
  noteFiles: NoteFiles | undefined,
): Effect.fn.Return<StartLanding, HostedRefusal, DatabaseServices> {
  const { workspaceId } = place;

  if (!(yield* hostedStoreOrUnavailable(isWorkspaceMember(userId, workspaceId)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const landed = {
    workspaceId,
    repository,
    taskRepository: null,
    task: undefined,
    mover: undefined,
  };

  if (place.blank === true) {
    return {
      ...landed,
      startedFrom: undefined,
      place: { taskId: null, workspaceId, descriptionSnapshot: null, prompt: null },
    };
  }

  const brief = fitter === undefined ? place.prompt : fitter.prompt;

  if (brief === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  const handed = yield* handedOf(brief, place, fitter, noteFiles);

  return {
    ...landed,
    startedFrom: handed.startedFrom,
    place: { taskId: null, workspaceId, descriptionSnapshot: null, prompt: handed.text },
  };
});

const startWorkspaceOf = Effect.fnUntraced(function* (
  userId: string,
  place: StartWhere,
  landed: StoredTask | undefined,
): Effect.fn.Return<string, HostedRefusal, DatabaseServices> {
  if (place.taskId === null) return place.workspaceId;

  if (landed !== undefined && landed.task.id === place.taskId) return landed.task.workspaceId;
  const read = yield* hostedStoreOrUnavailable(readTask(yield* memberDb(userId), place.taskId));

  if (Option.isNone(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return read.value.task.workspaceId;
});

const landingOf = Effect.fnUntraced(function* (
  userId: string,
  place: StartPlace,
  repository: string | null,
  fitter: ReplayFitter | undefined,
  noteFiles: NoteFiles | undefined,
  landed: StoredTask | undefined,
): Effect.fn.Return<StartLanding, HostedRefusal, DatabaseServices> {
  if (place.taskId === null) {
    return yield* tasklessLandingOf(userId, place, repository, fitter, noteFiles);
  }

  const brief = fitter === undefined ? place.prompt : fitter.prompt;

  const read =
    landed !== undefined && landed.task.id === place.taskId
      ? Option.some(landed)
      : yield* hostedStoreOrUnavailable(readTask(yield* memberDb(userId), place.taskId));

  if (Option.isNone(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { task, ownerId } = read.value;
  const taskRepository = task.repository ?? null;
  const mover = ownerId === userId ? userId : undefined;

  if (place.blank === true) {
    return {
      startedFrom: undefined,
      workspaceId: task.workspaceId,
      repository,
      taskRepository,
      task,
      mover,
      place: { taskId: place.taskId, descriptionSnapshot: null, prompt: null },
    };
  }

  const unwritten = task.description.body.trim() === "" && task.lastEdit === undefined;
  const words = brief ?? (unwritten ? (read.value.brief ?? undefined) : undefined);

  const handed = yield* handedOf(words ?? descriptionMarkdown(task), place, fitter, noteFiles);

  return {
    startedFrom: handed.startedFrom,
    workspaceId: task.workspaceId,
    repository,
    taskRepository,
    task,
    mover,
    place:
      words === undefined
        ? { taskId: place.taskId, descriptionSnapshot: handed.text, prompt: null }
        : { taskId: place.taskId, descriptionSnapshot: null, prompt: handed.text },
  };
});

const discardedAt = (
  userId: string,
  agent: Agent,
  said: string,
  reason: string,
  failed: StartFailed,
) =>
  Effect.andThen(
    agentFailureSaid(said, reason, true),
    Effect.andThen(
      Effect.ignore(hostedStoreOrUnavailable(discardAgent(userId, agent.id))),
      startFailed(userId, agent, failed),
    ),
  );

const startFailed = (userId: string, agent: Agent, { failure, startedBy }: StartFailed) =>
  recordServerEvent(
    SERVER_EVENT.AGENT_START_FAIL,
    { userId, workspaceId: agent.organizationId },
    {
      failure,
      started_by: startedBy,
      agent_kind: agent.kind,
    },
  );

interface StartFailed {
  readonly failure: ServerAgentStartFailure;
  readonly startedBy: ServerAgentStarter;
}

const starterOf = (ask: Pick<StartAsk, "startedBy" | "automationOrigin">) =>
  ask.startedBy !== undefined
    ? SERVER_AGENT_STARTER.AGENT
    : automationRun(ask) !== undefined
      ? SERVER_AGENT_STARTER.AUTOMATION
      : SERVER_AGENT_STARTER.MEMBER;

function startRuntimeOf(
  userId: string,
  workspaceId: string,
  model: string,
  keys: AccountKeyRows,
  asked: SandboxedAgent & { readonly deviceId?: string | undefined },
) {
  if (!runsInSandbox(asked)) return localAgentRuntimeChoice(model);

  return Effect.catch(placedRuntimeChoice(userId, workspaceId, model, keys, asked), (failure) => {
    if (failure instanceof AgentCredentialMissing)
      return Effect.fail(credentialMissing(failure.provider));

    if (failure instanceof AgentApiKeyUnreadable)
      return Effect.fail(HOSTED_REFUSAL.AGENT_API_KEY_UNREADABLE);

    return hostedStoreOrUnavailable(Effect.fail(failure));
  });
}

function startMachineOf(
  userId: string,
  asked: {
    readonly machine?: AgentMachineKind | undefined;
    readonly deviceId?: string | undefined;
    readonly sandboxProvider?: SandboxProviderKey | null | undefined;
  },
  runtime: NativeRuntime,
  inRepository: boolean,
) {
  return Effect.catch(agentMachineChoice(userId, asked, runtime, inRepository), (failure) =>
    failure instanceof LocalAgentRefused
      ? Effect.fail(localAgentRefused(failure.reason))
      : hostedStoreOrUnavailable(Effect.fail(failure)),
  );
}

function sourceOf(carried: SlackLineMetadata | undefined): AgentSource | undefined {
  if (carried === undefined) return undefined;

  return {
    kind: AGENT_SOURCE.SLACK,
    ...(carried.url === undefined ? undefined : { url: carried.url }),
  };
}

type Opening = { readonly sender: LineSender; readonly metadata: AwaitingLineMetadata };

function openingOf(
  agent: Agent,
  ask: Pick<StartAsk, "automationId" | "automationOrigin" | "startedBy" | "carried">,
  brief: { readonly prompt: string | null },
  taken: TakeoverRules["startLine"],
): Opening {
  const { automationId, automationOrigin, startedBy, carried } = ask;

  if (automationOrigin !== undefined) {
    return {
      sender: { kind: MESSAGE_SENDER.AUTOMATION, automationId, name: automationOrigin.name },
      metadata: automationLineMetadata(automationOrigin.firing),
    };
  }

  if (carried?.by !== undefined) {
    return { sender: { kind: MESSAGE_SENDER.SLACK, name: carried.by }, metadata: carried };
  }

  if (carried !== undefined) {
    return { sender: { kind: MESSAGE_SENDER.MEMBER, userId: agent.userId }, metadata: carried };
  }

  const sender: LineSender =
    startedBy === undefined
      ? { kind: MESSAGE_SENDER.MEMBER, userId: agent.userId }
      : agentLineSender(startedBy);

  const metadata: AwaitingLineMetadata =
    taken === undefined
      ? {
          channel: MESSAGE_CHANNEL.START,
          brief: brief.prompt === null ? START_LINE_BRIEF.DESCRIPTION : START_LINE_BRIEF.PROMPT,
        }
      : {
          channel: MESSAGE_CHANNEL.START,
          brief: taken.brief,
          source_agent_id: taken.sourceAgentId,
        };

  return { sender, metadata };
}

interface FolderFallback {
  readonly deviceId: string;
  readonly name: string;
  readonly vmsUnavailable: DeviceVmsUnavailable | null;
}

interface StartMachine {
  readonly asked: {
    readonly machine: AgentMachineKind;
    readonly deviceId?: string | undefined;
    readonly sandboxProvider: SandboxProviderKey | null;
  };
  readonly folderFallback?: FolderFallback | undefined;
}

export interface StartedAgent extends AgentStarted {
  readonly folderFallback?: FolderFallback | undefined;
}

interface DevicePlacement {
  readonly sandboxProvider: SandboxProviderKey | null;
  readonly folderFallback?: FolderFallback | undefined;
}

interface PlaceRead {
  readonly machine: AgentMachineKind;
  readonly deviceId?: string | null | undefined;
}

const IN_THE_CLOUD: StartMachine = {
  asked: { machine: AGENT_MACHINE.VERCEL, sandboxProvider: null },
};

const deviceSandboxOf = Effect.fnUntraced(function* (
  userId: string,
  { deviceId, name }: { readonly deviceId: string; readonly name: string },
): Effect.fn.Return<DevicePlacement, HostedRefusal, DatabaseServices> {
  const machine = Option.getOrUndefined(
    yield* hostedStoreOrUnavailable(hostMachineOf(userId, deviceId)),
  );

  const refusesVms = machine?.refusesVms === true;

  if (!refusesVms && machine?.runsVms === true) {
    return { sandboxProvider: SANDBOX_PROVIDER.HOST };
  }

  if ((yield* DeviceWithoutVms) === HOST_VM_FALLBACK.FOLDER) {
    yield* recordServerEvent(
      SERVER_EVENT.HOST_FOLDER_FALLBACK,
      { userId },
      { reason: machine?.vmsUnavailable ?? SERVER_HOST_VMS_UNREPORTED },
    );

    return {
      sandboxProvider: null,
      folderFallback: { deviceId, name, vmsUnavailable: machine?.vmsUnavailable ?? null },
    };
  }

  if (refusesVms) {
    return yield* Effect.fail(
      localAgentRefused(
        LOCAL_AGENT_REFUSAL.VMS_UNAVAILABLE,
        machine.vmsUnavailable === null
          ? { name }
          : { name, vmsUnavailable: machine.vmsUnavailable },
      ),
    );
  }

  return yield* Effect.fail(localAgentRefused(LOCAL_AGENT_REFUSAL.VMS_UNREPORTED, { name }));
});

const folderFallbackNoted = Effect.fnUntraced(function* (agent: Agent, fallback: FolderFallback) {
  const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
  const target = { userId: agent.userId, conversationId: agent.conversationId };

  yield* writer
    .markFolderFallback(target, {
      ownerId: agent.userId,
      deviceId: fallback.deviceId,
      vmsUnavailable: fallback.vmsUnavailable,
    })
    .pipe(Effect.catch(logStoreFailure), Effect.annotateLogs(agentLogIds(agent)));
});

const defaultPlaceOf = Effect.fnUntraced(function* (
  userId: string,
  task: Task | undefined,
  automated: boolean,
): Effect.fn.Return<PlaceRead, HostedRefusal, DatabaseServices> {
  if (automated) return { machine: AGENT_MACHINE.VERCEL };

  const newest =
    task === undefined
      ? Option.none()
      : yield* hostedStoreOrUnavailable(readNewestAgentPlace(userId, task.id));

  if (Option.isSome(newest)) return newest.value;
  const pick = yield* hostedStoreOrUnavailable(readRunsOnPick(userId));

  return Option.getOrElse(pick, (): PlaceRead => ({ machine: AGENT_MACHINE.VERCEL }));
});

const macDefaultChoice = Effect.fnUntraced(function* (
  userId: string,
  deviceId: string,
  accountDefault: ModelChoice,
): Effect.fn.Return<ModelChoice, HostedRefusal, DatabaseServices | ModelCatalog> {
  const runs = yield* hostedStoreOrUnavailable(macProvidersOf(userId, deviceId));
  const provider = providerModelOf(accountDefault.model)?.provider;

  if (provider !== undefined && runs.includes(provider)) {
    const listed = yield* (yield* ModelCatalog).read;
    const plan = HARNESS_SPEC[harnessOfProvider(provider)].plan;

    if (signInRefusalOf(listed, accountDefault.model, plan) === undefined) return accountDefault;
  }

  return connectedDefaultChoice((each) => runs.includes(each));
});

const machineOfStart = Effect.fnUntraced(function* (
  userId: string,
  ask: Pick<StartAsk, "runsOn" | "automationOrigin">,
  source: Agent | undefined,
  task: Task | undefined,
): Effect.fn.Return<StartMachine, HostedRefusal, DatabaseServices> {
  const place: PlaceRead =
    ask.runsOn ??
    (source !== undefined
      ? inheritedPlaceOf(userId, source)
      : yield* defaultPlaceOf(userId, task, ask.automationOrigin !== undefined));

  const placed = agentPlaceOf(place);

  if (placed.kind === AGENT_PLACE.CLOUD) return IN_THE_CLOUD;

  const { deviceId, name, paused } = yield* ownDeviceOf(userId, placed);

  if (paused && ask.runsOn === undefined && source === undefined) return IN_THE_CLOUD;

  const { sandboxProvider, folderFallback } = yield* deviceSandboxOf(userId, { deviceId, name });

  return { asked: { machine: AGENT_MACHINE.DEVICE, deviceId, sandboxProvider }, folderFallback };
});

const ownDeviceOf = Effect.fnUntraced(function* (
  userId: string,
  place: Exclude<AgentMachinePlace, { readonly kind: typeof AGENT_PLACE.CLOUD }>,
): Effect.fn.Return<
  {
    readonly machine: typeof AGENT_MACHINE.DEVICE;
    readonly deviceId: string;
    readonly name: string;
    readonly paused: boolean;
  },
  HostedRefusal,
  DatabaseServices
> {
  const device =
    place.kind === AGENT_PLACE.DEVICE_REMOVED
      ? undefined
      : Option.getOrUndefined(
          yield* hostedStoreOrUnavailable(deviceReachedBy(userId, place.deviceId)),
        );

  if (device === undefined) {
    return yield* Effect.fail(localAgentRefused(LOCAL_AGENT_REFUSAL.MAC_AWAY));
  }

  if (device.userId !== userId) {
    const owner = yield* hostedStoreOrUnavailable(readAccountName(device.userId));

    return yield* Effect.fail(
      localAgentRefused(LOCAL_AGENT_REFUSAL.NOT_OWNER, {
        name: device.name,
        ...(owner === undefined ? undefined : { owner }),
      }),
    );
  }

  if (yield* hostedStoreOrUnavailable(hostRemoved(yield* memberDb(userId), device.id))) {
    return yield* Effect.fail(HOSTED_REFUSAL.DEVICE_REMOVED);
  }

  return {
    machine: AGENT_MACHINE.DEVICE,
    deviceId: device.id,
    name: device.name,
    paused: device.agentsPausedAt !== null,
  };
});

const keptPick = (
  userId: string,
  ask: Pick<StartAsk, "runsOn" | "byTool" | "automationOrigin" | "forTeammate">,
) =>
  ask.runsOn === undefined ||
  ask.byTool === true ||
  ask.automationOrigin !== undefined ||
  ask.forTeammate === true
    ? Effect.void
    : keepRunsOnPick(userId, ask.runsOn).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(`the last Runs on pick could not be kept: ${failure._tag}`),
        ),
      );

const startedAsOf = Effect.fnUntraced(function* (
  userId: string,
  ask: StartAsk,
): Effect.fn.Return<string, HostedRefusal, DatabaseServices> {
  const { runsOn } = ask;

  if (runsOn?.machine !== AGENT_MACHINE.DEVICE || ask.forTeammate === true) return userId;
  const found = yield* hostedStoreOrUnavailable(deviceReachedBy(userId, runsOn.deviceId));

  if (Option.isNone(found) || found.value.userId === userId) return userId;
  const device = found.value;
  const owner = device.userId;

  const seen =
    ask.taskId === null
      ? isWorkspaceMember(owner, ask.workspaceId)
      : Effect.map(taskNamesOf(owner, [ask.taskId]), (names) => names.has(ask.taskId));

  if (yield* hostedStoreOrUnavailable(seen)) return owner;

  const name = yield* hostedStoreOrUnavailable(readAccountName(owner));

  return yield* Effect.fail(
    localAgentRefused(LOCAL_AGENT_REFUSAL.NOT_OWNER, {
      name: device.name,
      ...(name === undefined ? undefined : { owner: name }),
    }),
  );
});

const startingCwdOf = Effect.fnUntraced(function* (
  userId: string,
  landing: StartLanding,
  source: Agent | undefined,
  placed: SandboxedAgent & { readonly deviceId?: string | undefined },
  agentId: string,
): Effect.fn.Return<
  string | undefined,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | GitHubApp
> {
  const { repository, startedFrom, workspaceId } = landing;

  const inSandbox = runsInSandbox(placed);

  if (inSandbox && source !== undefined && startedFrom?.snapshot !== undefined) {
    return source.cwd ?? undefined;
  }

  const macFolder =
    inSandbox || placed.deviceId === undefined
      ? Option.none()
      : yield* hostedStoreOrUnavailable(macWorktreesFolder(userId, placed.deviceId, agentId));

  if (!inSandbox && Option.isNone(macFolder)) return undefined;

  const connected = yield* githubReachOrRefusal(connectedRepositories({ workspaceId, userId }));

  if (!inSandbox && repository === null && connected.length === 0) return undefined;

  return startingCwd(repository, connected, Option.getOrUndefined(macFolder));
});

interface NamedBase {
  readonly repository: string;
  readonly branch: string;
}

const baseNamed = (
  base: StartBase | undefined,
  { taskRepository }: StartLanding,
): Effect.Effect<NamedBase | undefined, HostedRefusal> => {
  if (base === undefined) return Effect.succeed(undefined);
  const repository = base.repository ?? taskRepository;

  return repository === null
    ? Effect.fail(HOSTED_REFUSAL.NO_REPOSITORY)
    : Effect.succeed({ repository, branch: base.branch });
};

const baseReached = Effect.fnUntraced(function* (
  { repository: named, branch }: NamedBase,
  landing: StartLanding,
  member: string | undefined,
): Effect.fn.Return<
  NewAgentRepository,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | GitHubApp
> {
  const { workspaceId, mover } = landing;
  const { repository, access } = yield* workspaceRepository(workspaceId, named, member, mover);

  if (access === GITHUB_ACCESS.TOKEN) {
    const escapesTranscriptCheck = landing.repository !== null;

    const listed =
      member === undefined
        ? []
        : yield* hostedStoreOrUnavailable(
            listWorkspaceTokenRepositories(yield* memberDb(member), workspaceId),
          );

    const agentReads = listed.some((each) => sameRepository(each.repository, repository.fullName));

    if (escapesTranscriptCheck || !agentReads) {
      return yield* Effect.fail(HOSTED_REFUSAL.REPOSITORY_NOT_REACHABLE);
    }
  }

  yield* confirmedBranch(workspaceId, repository.fullName, member, branch);

  return { repository: repository.fullName, baseBranch: branch };
});

const inheritedBases = Effect.fnUntraced(function* (
  extras: readonly AgentRepositoryEntry[],
  landing: StartLanding,
  member: string | undefined,
): Effect.fn.Return<
  readonly NewAgentRepository[],
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | GitHubApp
> {
  const kept = yield* Effect.forEach(extras, ({ repository, baseBranch }) =>
    baseBranch === null
      ? Effect.succeed([])
      : baseReached({ repository, branch: baseBranch }, landing, member).pipe(
          Effect.map((base) => [base]),
          Effect.catch((refusal) =>
            refusal.error === HOSTED_REFUSAL.BRANCH_NOT_FOUND.error ||
            refusal.error === HOSTED_REFUSAL.REPOSITORY_NOT_REACHABLE.error
              ? Effect.succeed([])
              : Effect.fail(refusal),
          ),
        ),
  );

  return kept.flat();
});

export const startAgent = /* @__PURE__ */ Effect.fn("web/startAgent")(function* (
  agentSessions: Effect.Effect<
    AgentSessions,
    HostedRefusal,
    HttpClient.HttpClient | DatabaseServices
  >,
  userId: string,
  ask: StartAsk,
): Effect.fn.Return<StartedAgent, HostedRefusal | ModelChoiceRefused, StartServices> {
  const startedAs = yield* startedAsOf(userId, ask);

  if (startedAs !== userId && ask.id !== undefined) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  if (startedAs !== userId) {
    return yield* startAgent(agentSessions, startedAs, { ...ask, forTeammate: true });
  }

  const held = ask.id === undefined ? Option.none() : yield* startedUnderId(userId, ask.id, ask);

  if (Option.isSome(held)) return { agent: held.value, created: false };

  const taken = yield* takeoverOf(userId, ask);

  if (taken.made !== undefined) {
    yield* agentSpansAnnotated({
      agentId: taken.made.id,
      userId: taken.made.userId,
      workspaceId: taken.made.organizationId,
      repository: taken.made.homeRepository,
      harness: undefined,
    });

    return { agent: taken.made, created: false };
  }

  const rules = takeoverRules(taken.from, ask);
  const inherited: Inherited = { from: taken.from, rules };
  const workspaceId = yield* startWorkspaceOf(userId, ask, ask.landed);

  const repository = rules.source?.repository ?? ask.repository ?? null;

  const { read, landing } = yield* landedInheriting(
    userId,
    ask,
    inherited,
    acceptedChoiceRead(userId, workspaceId, rules.choice, true),
    modelRuntimeOf,
    (fitter, noteFiles) => landingOf(userId, ask, repository, fitter, noteFiles, ask.landed),
  );

  const { keys, permissionMode } = read;
  const member = ask.automationOrigin === undefined ? userId : undefined;

  const reach: Effect.Effect<
    { readonly access: GitHubAccess } | undefined,
    HostedRefusal,
    StartServices
  > =
    landing.repository === null
      ? Effect.succeed(undefined)
      : workspaceRepository(landing.workspaceId, landing.repository, member, landing.mover);

  const named = yield* baseNamed(ask.base, landing);

  const ownBranch =
    named !== undefined && sameRepository(named.repository, landing.repository)
      ? named.branch
      : undefined;

  const replayed =
    named !== undefined &&
    Option.isSome(yield* hostedStoreOrUnavailable(readAgentByKey(userId, ask.idempotencyKey)));

  const base =
    named === undefined
      ? inheritedBases(taken.from?.told.extras ?? [], landing, member)
      : ownBranch === undefined && !replayed
        ? Effect.map(baseReached(named, landing, member), (reached) => [reached])
        : Effect.succeed([]);

  const branchOf =
    ownBranch === undefined || landing.repository === null
      ? inheritedBranchOf(userId, ask, rules.branch, landing, member)
      : Effect.as(
          replayed
            ? Effect.void
            : confirmedBranch(landing.workspaceId, landing.repository, member, ownBranch),
          ownBranch,
        );

  const brief = landing.place;
  const { words, serverWords } = rules.mentionWords(brief.prompt);
  const { attachments } = rules;

  const mentions =
    words === undefined
      ? Effect.void
      : Effect.asVoid(
          hostedStoreOrUnavailable(
            readMentioned(userId, words, {
              task: landing.task,
              workspaceId: landing.workspaceId,
              viewer: undefined,
              senderWords: "",
            }),
          ),
        );

  const [[[reached, branch], extraRepositories]] = yield* bothInOrder(
    bothInOrder(bothInOrder(reach, branchOf), base),
    mentions,
  );

  const where = yield* machineOfStart(userId, ask, rules.source, landing.task);

  const choice =
    rules.choice === undefined && where.asked.deviceId !== undefined && !runsInSandbox(where.asked)
      ? yield* macDefaultChoice(userId, where.asked.deviceId, read.choice)
      : read.choice;

  const runtime = yield* startRuntimeOf(userId, workspaceId, choice.model, keys, where.asked);

  const startingMode = startingPermissionMode(
    runtime.runtime,
    ask.permissionMode ?? permissionMode,
    member === undefined,
  );

  if (startingMode === undefined) return yield* Effect.fail(HOSTED_REFUSAL.PERMISSION_MODE_REFUSED);

  const placed = yield* startMachineOf(
    userId,
    where.asked,
    runtime.runtime,
    landing.repository !== null || ask.kind !== AGENT_KIND.MANAGER,
  );

  if (!runsInSandbox(placed)) {
    const listed = yield* (yield* ModelCatalog).read;
    const refused = signInRefusalOf(listed, choice.model, HARNESS_SPEC[runtime.runtime].plan);

    if (refused !== undefined) return yield* Effect.fail(refused);
  }

  if (placed.machine === AGENT_MACHINE.VERCEL) yield* cloudStartGate(userId, landing.workspaceId);

  const agentId = ask.id ?? randomUUID();

  const cwd =
    ask.kind === AGENT_KIND.MANAGER
      ? undefined
      : yield* startingCwdOf(userId, landing, rules.source, placed, agentId);

  const creating = createAgent(userId, {
    ...brief,
    automationId: ask.automationId,
    automationOrigin: ask.automationOrigin,
    automationRunId: ask.automationRunId,
    startedFrom: landing.startedFrom,
    source: sourceOf(ask.carried),
    startedByAgentId: (ask.startedBy ?? ask.startedFor)?.id,
    fromMessage: ask.cause === undefined ? undefined : fromMessageOfCause(ask.cause),
    title: rules.title,
    kind: ask.kind,
    personalName: ask.personalName,
    face: ask.face,
    managerTemplate: ask.managerTemplate,
    instructions: ask.instructions,
    privateTo: ask.privateTo,
    id: agentId,
    idempotencyKey: ask.idempotencyKey,
    model: choice.model,
    effort: choice.effort,
    contextWindow: choice.contextWindow,
    repository: landing.repository,
    runtime: runtime.runtime,
    payer: runtime.payer,
    machine: placed.machine,
    deviceId: placed.deviceId,
    sandboxProvider: placed.sandboxProvider ?? undefined,
    permissionMode: startingMode,
    githubAccess: reached?.access,
    startBranch: branch,
    cwd,
    extraRepositories,
    disabledServers: rules.disabledServers ?? [],
    mentionedServers:
      serverWords === undefined
        ? []
        : mentionedServers(serverWords, landing.task?.repository ?? landing.repository),
  });

  const { cause } = ask;

  const started = yield* Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.tap(creating, (made) =>
        Option.isSome(made) && made.value.created && cause !== undefined
          ? linkCause({ kind: ORIGIN_SUBJECT.AGENT, agentId: made.value.agent.id }, cause)
          : Effect.void,
      ),
    ),
  ).pipe(Effect.catch(agentCreateRefused));

  if (Option.isNone(started)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { agent, created, txid } = started.value;
  yield* agentSpansAnnotated({
    agentId: agent.id,
    userId: agent.userId,
    workspaceId: agent.organizationId,
    repository: agent.homeRepository,
    harness: runtime.runtime,
  });

  if (!created) return { agent, created };

  const folderFallback = rules.source === undefined ? where.folderFallback : undefined;

  if (folderFallback !== undefined) yield* folderFallbackNoted(agent, folderFallback);

  const handed = brief.prompt ?? brief.descriptionSnapshot;

  const opening = Effect.gen(function* () {
    if (handed === null) return;
    let asked = false;

    const opened = yield* Effect.gen(function* () {
      const sessions = yield* agentSessions.pipe(
        Effect.tapError((refusal) =>
          discardedAt(
            userId,
            agent,
            `the agent's runtime could not be reached to start a coding agent: ${refusal.error}`,
            refusal.error,
            { failure: SERVER_AGENT_START_FAILURE.UNREACHABLE, startedBy: starterOf(ask) },
          ),
        ),
      );

      asked = true;

      const kept =
        ask.keptFiles === undefined
          ? []
          : yield* ask
              .keptFiles({ userId: agent.userId, conversationId: agent.conversationId })
              .pipe(
                Effect.tapError((refusal) =>
                  discardedAt(
                    userId,
                    agent,
                    `a Start's attached files could not be kept: ${refusal.error}`,
                    refusal.error,
                    { failure: SERVER_AGENT_START_FAILURE.FIRST_LINE, startedBy: starterOf(ask) },
                  ),
                ),
              );

      return yield* startBoot(sessions, agent, {
        id: randomUUID(),
        sendKey: randomUUID(),
        text: handed,
        attachments: [...attachments, ...kept],
        line: {
          ...openingOf(agent, ask, brief, rules.startLine),
          ...(serverWords === undefined ? undefined : { serverWords }),
          mentionWords: words ?? "",
        },
      }).pipe(
        Effect.tapError((refusal) =>
          discardedAt(
            userId,
            agent,
            `a Start's first line was not queued: ${refusal.error}`,
            refusal.error,
            { failure: SERVER_AGENT_START_FAILURE.FIRST_LINE, startedBy: starterOf(ask) },
          ),
        ),
      );
    }).pipe(
      Effect.onError((cause) =>
        Cause.hasFails(cause)
          ? Effect.void
          : asked
            ? agentFailureSaid(
                `a Start was cut short while its agent's session was opening: ${causeKind(cause)}`,
                causeKind(cause),
                true,
              )
            : discardedAt(
                userId,
                agent,
                `a Start was cut short before its agent's session opened: ${causeKind(cause)}`,
                causeKind(cause),
                { failure: SERVER_AGENT_START_FAILURE.CUT_SHORT, startedBy: starterOf(ask) },
              ),
      ),
      Effect.annotateLogs(agentLogIds(agent)),
    );

    if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) {
      const refusal = failedCallRefusal(opened);

      if (opened.runtimeRefusal === RUNTIME_REFUSAL.NOT_HERE) {
        yield* agentFailureSaid(
          `a Start's open was refused: ${refusal.error}, status ${opened.status}`,
          refusal.error,
          true,
        ).pipe(Effect.annotateLogs(agentLogIds(agent)));
      }

      yield* hostedStoreOrUnavailable(discardAgent(userId, agent.id)).pipe(
        Effect.annotateLogs(agentLogIds(agent)),
      );
      yield* startFailed(userId, agent, {
        failure: SERVER_AGENT_START_FAILURE.REFUSED,
        startedBy: starterOf(ask),
      });

      return yield* Effect.fail(refusal);
    }

    yield* Effect.logInfo("a Start opened its agent's session").pipe(
      Effect.annotateLogs(agentLogIds(agent)),
    );
  }).pipe(Effect.andThen(keptPick(userId, ask)));

  yield* openedTakingOver(agentSessions, ask, inherited, agent, opening);
  let committed = txid;

  const { task } = landing;

  if (handed !== null && ask.byTool !== true && task !== undefined) {
    const begun = yield* beginTaskWorkCommitted(yield* memberDb(userId), task.id).pipe(
      Effect.catch((failure) => Effect.as(logStoreFailure(failure), Option.none())),
    );

    if (Option.isSome(begun)) committed = begun.value.txid;
  }

  if (ask.automationOrigin === undefined && ask.byTool !== true && task !== undefined) {
    const assigned = yield* assignUnassignedTaskCommitted(yield* memberDb(userId), task.id).pipe(
      Effect.catch((failure) => Effect.as(logStoreFailure(failure), Option.none())),
    );

    if (Option.isSome(assigned)) committed = assigned.value.txid;
  }

  yield* recordServerEvent(
    SERVER_EVENT.AGENT_START,
    { userId, workspaceId: agent.organizationId },
    {
      model: choice.model,
      effort: choice.effort,
      start_kind: rules.startKind,
      is_from_automation: automationRun(ask) !== undefined,
      started_by: starterOf(ask),
      has_task: task !== undefined,
      agent_kind: agent.kind,
      machine: agent.machine ?? AGENT_MACHINE.VERCEL,
    },
  );

  const fellBack = folderFallback === undefined ? undefined : { folderFallback };

  return committed === undefined
    ? { agent, created, ...fellBack }
    : { agent, created, txid: committed, ...fellBack };
});

export interface RequestedStart {
  readonly agent: AgentSummary;
  readonly created: boolean;
  readonly txid?: string;
}

export const requestedChoice = /* @__PURE__ */ Effect.fnUntraced(function* (
  request: Pick<AgentStartRequest, "model" | "effort" | "contextWindow">,
): Effect.fn.Return<ModelChoice | undefined, HostedRefusal> {
  const { model, effort, contextWindow } = request;

  if (
    (model === undefined) !== (effort === undefined) ||
    (contextWindow !== undefined && model === undefined)
  ) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return model !== undefined && effort !== undefined
    ? { model, effort, ...(contextWindow === undefined ? undefined : { contextWindow }) }
    : undefined;
});

export const requestedAsk = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  request: AgentStartRequest,
  beside: {
    readonly summaryModel?: SummaryModelOf | undefined;
    readonly startedFor?: Agent | undefined;
    readonly repository?: string | undefined;
  } = {},
): Effect.fn.Return<AgentAsk, HostedRefusal> {
  const { summaryModel, startedFor, repository } = beside;
  const asked = request.note === "" ? undefined : request.note;
  const note = startedFor === undefined ? asked : managersAgentNote(startedFor, asked);
  const choice = yield* requestedChoice(request);
  const files = request.attachments ?? [];
  const uploads = files.some(isUploadedAttachment);

  const keptFiles: KeptFiles | undefined = uploads
    ? (target) => handedFilesOf(userId, target, files)
    : undefined;

  return {
    id: request.id,
    idempotencyKey: request.idempotencyKey,
    choice,
    prompt: request.prompt,
    attachments:
      request.attachments === undefined || uploads
        ? undefined
        : inlineAttachmentsOf(request.attachments),
    keptFiles,
    disabledServers: request.disabledServers,
    from: request.from,
    archivesSource: {
      by: AGENT_ARCHIVER.MEMBER,
      userId,
      reason: CONTINUED_ARCHIVE_REASON,
    },
    note,
    blank: request.blank,
    runsOn: request.runsOn,
    base: request.branch === undefined ? undefined : { repository, branch: request.branch },
    title: request.title,
    permissionMode: request.permissionMode,
    summaryModel,
    startedFor,
  };
});

export const requestedStart = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  started: Effect.Effect<StartedAgent, HostedRefusal | ModelChoiceRefused, StartServices>,
): Effect.fn.Return<RequestedStart, HostedRefusal, StartServices> {
  const { agent, created, txid } = yield* started.pipe(
    Effect.catchTag("ModelChoiceRefused", () => Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)),
  );

  const summary = yield* summaryOf(yield* memberDb(userId), agent);

  return { agent: summary, created, ...(txid === undefined ? undefined : { txid }) };
});

export const startRequestedAgent = (
  agentSessions: Effect.Effect<
    AgentSessions,
    HostedRefusal,
    HttpClient.HttpClient | DatabaseServices
  >,
  userId: string,
  where: StartWhere,
  request: AgentStartRequest,
  summaryModel?: SummaryModelOf,
): Effect.Effect<RequestedStart, HostedRefusal, StartServices> =>
  Effect.flatMap(requestedAsk(userId, request, { summaryModel }), (ask) =>
    requestedStart(userId, startAgent(agentSessions, userId, { ...ask, ...whereOf(where) })),
  );
