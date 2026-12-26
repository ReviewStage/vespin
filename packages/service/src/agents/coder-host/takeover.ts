import { claudeProjectKey, RUNNER_TRANSCRIPTS } from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  AGENT_PLACE,
  type AgentMachinePlace,
  agentPlaceOf,
} from "@repo/database/models/agent-place";
import { besideOwn, readAgentRepositories } from "@repo/database/models/agent-repositories";
import {
  type Agent,
  listPublishedAgentsById,
  readAgentByKey,
  readAgentContext,
  readAgentRouting,
} from "@repo/database/models/agent-store";
import { copySessionEntries, holdsSession } from "@repo/database/models/claude-session-entries";
import { readForkCut, readNativeRewind } from "@repo/database/models/conversation-rewind";
import { standsBeforeSwitch } from "@repo/database/models/message-reads";
import { standingSessionsOf } from "@repo/database/models/recorded-session";
import { readTaskHeader, readTaskWorkspace } from "@repo/database/models/task-store";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { storeWriter } from "@repo/database/models/writer";
import type { StoredArchive } from "@repo/database/schemas/agent";
import {
  type NoteFiles,
  type Replay,
  stepsBytes,
  summaryBytes,
  utf8Bytes,
} from "@repo/features/agent-replay";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  AGENT_MACHINE,
  type AgentAttachment,
  type AgentMachineKind,
  type AgentPullRequest,
  type AgentRunsOnRequest,
  type AgentStartFrom,
  CONTEXT_WINDOW,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import type { ModelChoice } from "@repo/features/models-wire";
import { bothInOrder } from "@repo/runtime/effect";
import { SandboxRegistry } from "@repo/sandbox";
import { START_LINE_BRIEF } from "@repo/wire";
import { Effect, Option, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { SERVER_AGENT_START_KIND, type ServerAgentStartKind } from "../../events/server-events.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { ModelCatalog } from "../../providers/model-catalog.js";
import { archivedAgent } from "../agent-change.js";
import { putAwaySnapshotOf } from "../agent-sandbox-open.js";
import { macCheckoutsOf } from "../machine/device-machine.js";
import { runsInSandbox, runsOnHostVm } from "../machine/in-sandbox.js";
import { MENTIONED_BOUNDS } from "../mentioned-context.js";
import { agentCwdOf, ownFolderOf } from "../repository-folder.js";
import { deploymentSandboxDeletes } from "../session-sandboxes.js";
import type { AgentSessions, TypedTurn } from "../sessions/agent-sessions.js";
import type { AccountKeyRows } from "./agent-runtime-choice.js";
import { contextWindowOf } from "./context.js";
import type { NativeRuntime } from "./native-runtime.js";
import { agentPublished } from "./published.js";
import {
  type FittedReplay,
  lineageOf,
  replayOf,
  type SourceWork,
  type StartFrom,
  sourceTranscriptOf,
  TAKEN_ON,
} from "./replay.js";
import {
  type FittedSteps,
  filesBytes,
  fitReplay,
  fromEveEstimate,
  measuredBoundBytes,
  REPLAY_FIT,
  replayBudgetBytes,
  replayTokens,
  replayWindowTokens,
  type SummaryModelOf,
  summarizeSteps,
  withinWindow,
} from "./replay-summary.js";
import { copySourceWork, SNAPSHOT_MISS, type SourceCopyServices } from "./snapshot.js";
import { canceledTurn } from "./stop.js";
import { harnessOfModel } from "./switch.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const TAKEOVER = { FRESH: "fresh", CONTINUE: "continue", FORK: "fork" } as const;

type Takeover = (typeof TAKEOVER)[keyof typeof TAKEOVER];

export type TakeoverAsk = StartWhere & {
  readonly idempotencyKey: string;
  readonly from?: AgentStartFrom | undefined;
  readonly choice: ModelChoice | undefined;
  readonly note?: string | undefined;
  readonly attachments?: readonly AgentAttachment[] | undefined;
  readonly disabledServers?: readonly string[] | undefined;
  readonly serverWords?: string | undefined;
  readonly title?: string | undefined;
  readonly startedBy?: Agent | undefined;
  readonly archivesSource?: StoredArchive | undefined;
  readonly summaryModel?: SummaryModelOf | undefined;
  readonly runsOn?: AgentRunsOnRequest | undefined;
};

export type StartWhere = TaskWhere | WorkspaceWhere;

interface TaskWhere {
  readonly taskId: string;
}

export interface WorkspaceWhere {
  readonly taskId: null;
  readonly workspaceId: string;
  readonly repository: string | null;
  readonly extraRepositories?: readonly string[] | undefined;
}

interface TakenLine {
  readonly brief: typeof START_LINE_BRIEF.CONTINUE | typeof START_LINE_BRIEF.FORK;
  readonly sourceAgentId: string;
}

interface MentionWords {
  readonly words: string | undefined;
  readonly serverWords: string | undefined;
}

export interface TakeoverRules {
  readonly kind: Takeover;
  readonly source: Agent | undefined;
  readonly choice: ModelChoice | undefined;
  readonly choiceInherited: boolean;
  readonly attachments: readonly AgentAttachment[];
  readonly disabledServers: readonly string[] | undefined;
  readonly title: string | undefined;
  readonly stopsSource: boolean;
  readonly branch: string | null;
  readonly startKind: ServerAgentStartKind;
  readonly startLine: TakenLine | undefined;
  readonly mentionWords: (handed: string | null) => MentionWords;
}

export interface ReplayFitter {
  readonly prompt: string | undefined;
  readonly fit: (
    firstMessage: (replay: Replay | undefined) => string,
  ) => Effect.Effect<FittedReplay, never, DatabaseServices>;
}

export interface Inherited {
  readonly from: StartFrom | undefined;
  readonly rules: TakeoverRules;
}

export type TakeoverRead =
  | { readonly made: Agent }
  | { readonly made: undefined; readonly from: StartFrom | undefined };

interface AcceptedRead {
  readonly choice: ModelChoice;
  readonly keys: AccountKeyRows;
}

const CONTINUED_SUFFIX = " (continued)";

const CONTINUED_SUFFIXES = /(?: \(continued\))+$/u;

const START_KIND_OF: Readonly<Record<Takeover, ServerAgentStartKind>> = {
  [TAKEOVER.FRESH]: SERVER_AGENT_START_KIND.FRESH,
  [TAKEOVER.CONTINUE]: SERVER_AGENT_START_KIND.CONTINUE,
  [TAKEOVER.FORK]: SERVER_AGENT_START_KIND.FORK,
};

function continuedTitle(source: string | null): string | undefined {
  const base = (source ?? "").replace(CONTINUED_SUFFIXES, "").trim();

  if (base === "") return undefined;
  const room = AGENT_BOUNDS.MAX_TITLE_CHARS - CONTINUED_SUFFIX.length;
  let kept = "";

  for (const char of base) {
    if (kept.length + char.length > room) break;
    kept += char;
  }

  return `${kept.trimEnd()}${CONTINUED_SUFFIX}`;
}

function wordsOf(prompt: string | undefined, note: string | undefined): string | undefined {
  const words = [prompt, note].filter((each) => each !== undefined);

  return words.length === 0 ? undefined : words.join("\n\n");
}

function noteFilesOf(files: readonly AgentAttachment[]): NoteFiles {
  const text = files.filter((file) => file.mediaType === AGENT_ATTACHMENT_TYPE.TEXT).length;

  return { text, other: files.length - text };
}

function takeoverKindOf(from: StartFrom): Takeover {
  return from.told.messageId === undefined ? TAKEOVER.CONTINUE : TAKEOVER.FORK;
}

export function placeOfAgent(
  agent: Pick<Agent, "taskId" | "organizationId" | "repository">,
): StartWhere {
  return agent.taskId === null
    ? { taskId: null, workspaceId: agent.organizationId, repository: agent.repository }
    : { taskId: agent.taskId };
}

function standsIn(agent: Pick<Agent, "taskId" | "organizationId">, place: StartWhere): boolean {
  return place.taskId === null
    ? agent.taskId === null && agent.organizationId === place.workspaceId
    : agent.taskId === place.taskId;
}

type InheritedPlace = {
  readonly machine: AgentMachineKind;
  readonly deviceId?: string | null | undefined;
};

export function inheritedPlaceOf(
  userId: string,
  source: Pick<Agent, "userId" | "machine" | "deviceId">,
): InheritedPlace {
  const machine = source.machine ?? AGENT_MACHINE.VERCEL;

  if (machine === AGENT_MACHINE.DEVICE && source.userId !== userId) {
    return { machine: AGENT_MACHINE.VERCEL };
  }

  return { machine, deviceId: source.deviceId };
}

function forksDriveOn(place: InheritedPlace): boolean {
  return place.machine !== AGENT_MACHINE.DEVICE;
}

export function whereOf(place: StartWhere): StartWhere {
  if (place.taskId !== null) return { taskId: place.taskId };
  const { workspaceId, repository, extraRepositories } = place;

  return { taskId: null, workspaceId, repository, extraRepositories };
}

export function takeoverRules(from: StartFrom | undefined, ask: TakeoverAsk): TakeoverRules {
  const own = ask.attachments ?? [];

  if (from === undefined) {
    return {
      kind: TAKEOVER.FRESH,
      source: undefined,
      choice: ask.choice,
      choiceInherited: false,
      attachments: own,
      disabledServers: ask.disabledServers,
      title: ask.title,
      stopsSource: false,
      branch: null,
      startKind: START_KIND_OF[TAKEOVER.FRESH],
      startLine: undefined,
      mentionWords: (handed) => {
        const words = handed ?? ask.note;

        return { words, serverWords: ask.serverWords ?? words };
      },
    };
  }

  const { source } = from;
  const kind = takeoverKindOf(from);
  const continued = kind === TAKEOVER.CONTINUE;
  const words = wordsOf(from.prompt, ask.note);
  const serverWords = ask.serverWords ?? wordsOf(from.serverWords ?? from.prompt, ask.note);

  return {
    kind,
    source,
    choice: ask.choice ?? from.choice,
    choiceInherited: ask.choice === undefined,
    attachments: [...from.attachments, ...own],
    disabledServers: ask.disabledServers ?? from.disabledServers,
    title: ask.title ?? (continued ? continuedTitle(source.title) : undefined),
    stopsSource: continued,
    branch: source.startBranch,
    startKind: START_KIND_OF[kind],
    startLine: {
      brief: continued ? START_LINE_BRIEF.CONTINUE : START_LINE_BRIEF.FORK,
      sourceAgentId: source.id,
    },
    mentionWords: () => ({ words, serverWords }),
  };
}

export const madeInPlace = Effect.fnUntraced(function* (
  userId: string,
  made: Agent,
  place: StartWhere,
): Effect.fn.Return<boolean, HostedRefusal, DatabaseServices> {
  if (!standsIn(made, place)) return false;

  if (place.taskId === null) {
    return yield* hostedStoreOrUnavailable(isWorkspaceMember(userId, place.workspaceId));
  }

  return Option.isSome(
    yield* hostedStoreOrUnavailable(readTaskWorkspace(yield* memberDb(userId), place.taskId)),
  );
});

export const startedFromBefore = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  idempotencyKey: string,
  from: Pick<AgentStartFrom, "agentId" | "messageId">,
  place: StartWhere | undefined,
): Effect.fn.Return<Option.Option<Agent>, HostedRefusal, DatabaseServices> {
  const made = yield* hostedStoreOrUnavailable(readAgentByKey(userId, idempotencyKey));
  const startedFrom = Option.isSome(made) ? made.value.startedFrom : null;

  if (
    Option.isNone(made) ||
    startedFrom?.agentId !== from.agentId ||
    startedFrom.messageId !== from.messageId
  ) {
    return Option.none();
  }

  if (!(yield* madeInPlace(userId, made.value, place ?? placeOfAgent(made.value)))) {
    return Option.none();
  }

  return made;
});

function stillOpen(published: AgentPullRequest | null): boolean {
  return (
    published !== null &&
    (published.state === PULL_REQUEST_STATE.OPEN || published.state === PULL_REQUEST_STATE.DRAFT)
  );
}

const goesOnInPullRequest = (userId: string, source: Agent, stored: AgentPullRequest | null) =>
  source.branch === null || !stillOpen(stored)
    ? Effect.succeed(false)
    : agentPublished(userId, source).pipe(
        Effect.map((answer) => stillOpen(answer.pullRequest)),
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning(
              `the pull request of an agent being continued could not be read: ${failure._tag}`,
            ),
            false,
          ),
        ),
      );

const sourceWorkOf = (
  userId: string,
  source: Agent,
  repository: string | null,
  forked: boolean,
  idempotencyKey: string,
  forksDrive: boolean,
) => {
  const missed: SourceWork = {
    on: TAKEN_ON.COPY,
    copy: { copied: false, miss: SNAPSHOT_MISS.FAILED },
  };

  return Effect.gen(function* () {
    if (source.machine === AGENT_MACHINE.DEVICE) {
      return {
        on: TAKEN_ON.COPY,
        copy: { copied: false, miss: SNAPSHOT_MISS.ON_DEVICE },
      } satisfies SourceWork;
    }

    const [session] =
      forksDrive && source.repository?.toLowerCase() === repository?.toLowerCase()
        ? yield* standingSessionsOf(source.userId, [source.conversationId])
        : [];

    const saved = session === undefined ? undefined : yield* putAwaySnapshotOf(session.sessionId);

    if (saved !== undefined) {
      return {
        on: TAKEN_ON.SNAPSHOT,
        snapshotId: saved.snapshotId,
        provider: saved.provider,
        namespace: (yield* SandboxRegistry).namespace,
      } satisfies SourceWork;
    }

    const copy = yield* copySourceWork(userId, source, repository, forked, idempotencyKey);

    return { on: TAKEN_ON.COPY, copy } satisfies SourceWork;
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning(`the source's sandbox was not read: ${String(failure)}`), missed),
    ),
  );
};

const placeRepository = (userId: string, place: StartWhere) =>
  Effect.gen(function* () {
    if (place.taskId === null) return place.repository;

    const task = yield* hostedStoreOrUnavailable(
      readTaskHeader(yield* memberDb(userId), place.taskId),
    );

    return Option.isSome(task) ? task.value.repository : null;
  });

export const startFromOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  place: StartWhere,
  from: AgentStartFrom,
  noteFiles: readonly AgentAttachment[],
  { idempotencyKey, runsOn, note }: Pick<TakeoverAsk, "idempotencyKey" | "runsOn" | "note">,
): Effect.fn.Return<StartFrom, HostedRefusal, DatabaseServices | SourceCopyServices> {
  const [found] = yield* hostedStoreOrUnavailable(listPublishedAgentsById(userId, [from.agentId]));

  if (found === undefined || !standsIn(found.agent, place)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const { agent: source, published } = found;

  if (runsOnHostVm(source)) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const repository = yield* placeRepository(userId, place);

  const { lineage, carried } = yield* hostedStoreOrUnavailable(
    lineageOf(userId, source, repository),
  );

  const transcript = yield* sourceTranscriptOf(source, from, noteFiles);
  const forked = from.messageId !== undefined;
  const sourceTarget = { userId: source.userId, conversationId: source.conversationId };

  if (
    from.messageId !== undefined &&
    (yield* hostedStoreOrUnavailable(standsBeforeSwitch(sourceTarget, from.messageId)))
  ) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const forksDrive = forksDriveOn(runsOn ?? inheritedPlaceOf(userId, source));
  const work = yield* sourceWorkOf(userId, source, repository, forked, idempotencyKey, forksDrive);
  const inPullRequest = !forked && (yield* goesOnInPullRequest(userId, source, published));

  const extras = besideOwn(
    source.repository,
    yield* hostedStoreOrUnavailable(readAgentRepositories(userId, source.id)),
  );

  const edited = yield* transcript.edited;

  return {
    source,
    lineage,
    prompt: transcript.prompt,
    attachments: transcript.attachments,
    steps: transcript.steps,
    totalSteps: transcript.totalSteps,
    carriedSummary: transcript.carriedSummary,
    choice: { model: source.model, effort: source.effort, contextWindow: source.contextWindow },
    disabledServers: source.disabledServers,
    serverWords: source.automationOrigin?.prompt,
    told: {
      published,
      work,
      carried,
      forked: { at: forked, edited },
      unkept: transcript.unkept,
      inPullRequest,
      extras,
      messageId: from.messageId,
      noted: note !== undefined,
    },
  };
});

export const takeoverOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  ask: TakeoverAsk,
): Effect.fn.Return<TakeoverRead, HostedRefusal, DatabaseServices | SourceCopyServices> {
  const asked = ask.from;

  if (asked === undefined) {
    const made = yield* hostedStoreOrUnavailable(readAgentByKey(userId, ask.idempotencyKey));

    if (Option.isSome(made) && (yield* madeInPlace(userId, made.value, whereOf(ask)))) {
      return { made: made.value };
    }

    return { made: undefined, from: undefined };
  }

  const made = yield* startedFromBefore(userId, ask.idempotencyKey, asked, ask);

  if (Option.isSome(made)) return { made: made.value };
  const other = yield* hostedStoreOrUnavailable(readAgentByKey(userId, ask.idempotencyKey));

  if (Option.isSome(other)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  const from = yield* startFromOf(userId, whereOf(ask), asked, ask.attachments ?? [], ask);

  return { made: undefined, from };
});

const measuredStepOf = Effect.fnUntraced(function* (userId: string, lineage: readonly Agent[]) {
  for (const agent of lineage) {
    const context = yield* readAgentContext(userId, agent.id).pipe(
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => Option.none()),
    );

    if (Option.isSome(context) && context.value.lastStep !== null) {
      return { step: context.value.lastStep, compacted: context.value.compactedAt !== null };
    }
  }

  return undefined;
});

const replayFitterOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  from: StartFrom,
  choice: ModelChoice,
  summaryModel: SummaryModelOf | undefined,
  files: readonly AgentAttachment[],
): Effect.fn.Return<ReplayFitter, never, DatabaseServices | ModelCatalog> {
  const catalog = yield* ModelCatalog;
  const offered = yield* catalog.read;

  const windowTokens = contextWindowOf(
    offered,
    choice.model,
    choice.contextWindow ?? CONTEXT_WINDOW.LONG,
  );

  const fitTokens = replayWindowTokens(windowTokens, harnessOfModel(choice.model));

  const lowest = offered.find((model) => model.id === choice.model)?.efforts[0] ?? choice.effort;
  const measured = yield* measuredStepOf(userId, from.lineage);

  const estimated =
    measured === undefined
      ? 0
      : measured.step.systemPromptTokens + measured.step.toolDefinitionTokens;

  const instructions =
    estimated === 0 ? REPLAY_FIT.INSTRUCTIONS_FALLBACK_TOKENS : fromEveEstimate(estimated);

  const bound = measuredBoundBytes(
    measured === undefined
      ? undefined
      : { inputTokens: measured.step.inputTokens, compacted: measured.compacted },
    stepsBytes(from.steps) + summaryBytes(from.carriedSummary),
  );

  const model =
    summaryModel === undefined
      ? undefined
      : yield* summaryModel(userId, from.source.organizationId, choice, lowest);

  const besideBytes = filesBytes(files) + MENTIONED_BOUNDS.PART_CHARS;

  return {
    prompt: from.prompt,
    fit: (firstMessage) =>
      Effect.gen(function* () {
        const budget = replayBudgetBytes(
          fitTokens,
          instructions,
          utf8Bytes(firstMessage(undefined)) + filesBytes(files),
        );

        const fitted = yield* fitReplay(
          from.steps,
          from.carriedSummary,
          bound === undefined ? budget : Math.min(budget, bound),
          (dropped, earlier) =>
            model === undefined
              ? Effect.succeed(Option.none())
              : summarizeSteps(model, dropped, windowTokens, earlier),
        );

        const promptTokens = (steps: FittedSteps) =>
          instructions +
          replayTokens(
            utf8Bytes(firstMessage(replayOf(from, steps.kept, steps.summary).replay)) + besideBytes,
          );

        const held = withinWindow(fitted, promptTokens, fitTokens);

        if (held !== fitted) {
          yield* Effect.logWarning(
            `a replay was cut to fit the window: ${held.kept.length} of ${fitted.kept.length} steps kept, its summary ${held.summary === undefined ? "left out" : "kept"}`,
          );
        }

        return replayOf(from, held.kept, held.summary);
      }),
  };
});

interface CarriedSession {
  readonly session: string;
  readonly cutBefore: string | undefined;
  readonly movedFrom: string | undefined;
}

interface MachineCheckouts {
  readonly cwdOf: (agent: Agent) => string;
  readonly checkoutPathOf: (agent: Agent) => string;
}

const SANDBOX_CHECKOUTS: MachineCheckouts = {
  cwdOf: agentCwdOf,
  checkoutPathOf: ownFolderOf,
};

const checkoutsOn = (
  userId: string,
  place: AgentMachinePlace,
): Effect.Effect<Option.Option<MachineCheckouts>, HostedRefusal, DatabaseServices> => {
  switch (place.kind) {
    case AGENT_PLACE.CLOUD:
      return Effect.succeed(Option.some(SANDBOX_CHECKOUTS));
    case AGENT_PLACE.DEVICE:
      return hostedStoreOrUnavailable(macCheckoutsOf(userId, place.deviceId));
    case AGENT_PLACE.DEVICE_REMOVED:
      return Effect.succeed(Option.none());
  }
};

const sessionCutOf = Effect.fnUntraced(function* (from: StartFrom) {
  const { source, told } = from;
  const target = { userId: source.userId, conversationId: source.conversationId };

  if (told.messageId === undefined) {
    const rewind = yield* hostedStoreOrUnavailable(readNativeRewind(target));

    return Option.some(Option.getOrUndefined(rewind));
  }

  const cut = yield* hostedStoreOrUnavailable(readForkCut(target, told.messageId));

  return Result.isSuccess(cut) ? Option.some(cut.success) : Option.none();
});

const carriedSessionOf = Effect.fnUntraced(function* (
  userId: string,
  ask: Pick<TakeoverAsk, "runsOn">,
  from: StartFrom,
  runtime: Effect.Effect<NativeRuntime>,
) {
  const { source } = from;
  const sourceMachine = source.machine ?? AGENT_MACHINE.VERCEL;
  const place = ask.runsOn ?? inheritedPlaceOf(userId, source);

  const [onto, off] = yield* Effect.all([
    checkoutsOn(userId, agentPlaceOf(place)),
    checkoutsOn(source.userId, agentPlaceOf(source)),
  ]);

  if (Option.isNone(onto) || Option.isNone(off)) return undefined;
  const routing = yield* hostedStoreOrUnavailable(readAgentRouting(source.userId, source.id));
  const read = Option.getOrUndefined(routing);

  if (read?.nativeSession == null) return undefined;

  if ((yield* runtime) !== read.runtime) return undefined;

  const held = yield* hostedStoreOrUnavailable(
    holdsSession(source.userId, source.conversationId, read.nativeSession),
  );

  if (!held) return undefined;
  const cut = yield* sessionCutOf(from);

  if (Option.isNone(cut)) return undefined;
  const shared = place.machine === AGENT_MACHINE.VERCEL && sourceMachine === AGENT_MACHINE.VERCEL;

  const stays =
    shared &&
    (from.told.work.on === TAKEN_ON.SNAPSHOT || source.cwd !== null || source.repository === null);

  return {
    session: read.nativeSession,
    cutBefore: cut.value,
    movedFrom: stays ? undefined : off.value.checkoutPathOf(source),
  } satisfies CarriedSession;
});

function carryingTranscript(from: StartFrom, carried: CarriedSession): StartFrom {
  return {
    ...from,
    steps: [],
    totalSteps: 0,
    carriedSummary: undefined,
    told: {
      ...from.told,
      transcript: carried.session,
      transcriptCut: carried.cutBefore,
      transcriptMovedFrom: carried.movedFrom,
    },
  };
}

export const landedInheriting = <
  A extends AcceptedRead,
  L extends { readonly repository: string | null },
  E1,
  R1,
  E2,
  R2,
>(
  userId: string,
  ask: TakeoverAsk,
  inherited: Inherited,
  accepted: Effect.Effect<A, E1, R1>,
  runtimeOf: (model: string) => Effect.Effect<NativeRuntime>,
  land: (
    fitter: ReplayFitter | undefined,
    noteFiles: NoteFiles | undefined,
  ) => Effect.Effect<L, E2, R2>,
): Effect.Effect<
  { readonly read: A; readonly landing: L },
  E1 | E2 | HostedRefusal,
  R1 | R2 | DatabaseServices | ModelCatalog
> => {
  const { from, rules } = inherited;

  if (from === undefined) {
    return Effect.map(bothInOrder(accepted, land(undefined, undefined)), ([read, landing]) => ({
      read,
      landing,
    }));
  }

  return Effect.gen(function* () {
    const read = yield* accepted;
    const session = yield* carriedSessionOf(userId, ask, from, runtimeOf(read.choice.model));
    const handedFrom = session === undefined ? from : carryingTranscript(from, session);

    const fitter = yield* replayFitterOf(
      userId,
      handedFrom,
      read.choice,
      ask.summaryModel,
      rules.attachments,
    );

    const landing = yield* land(fitter, noteFilesOf(ask.attachments ?? []));

    return { read, landing };
  });
};

const stoppedSource = (
  agentSessions: Effect.Effect<
    AgentSessions<TypedTurn>,
    HostedRefusal,
    HttpClient.HttpClient | DatabaseServices
  >,
  source: Agent,
  by: string | undefined,
) =>
  canceledTurn(
    agentSessions,
    storeWriter({ tools: CODER_TOOL_SET }),
    source,
    by === undefined ? {} : { by },
  ).pipe(
    Effect.as(true),
    Effect.catch((refusal) =>
      Effect.as(
        Effect.logWarning(`the agent a continue took over from was not stopped: ${refusal.error}`),
        false,
      ),
    ),
  );

const archivedSource = (userId: string, source: Agent, archivedBy: StoredArchive) =>
  Effect.flatMap(memberDb(userId), (db) =>
    archivedAgent(
      deploymentSandboxDeletes,
      storeWriter({ tools: CODER_TOOL_SET }),
      db,
      source,
      true,
      archivedBy,
    ),
  ).pipe(
    Effect.asVoid,
    Effect.catch((refusal) =>
      Effect.logWarning(`the agent a continue took over from was not archived: ${refusal.error}`),
    ),
  );

export const openedTakingOver = <E, R>(
  agentSessions: Effect.Effect<
    AgentSessions<TypedTurn>,
    HostedRefusal,
    HttpClient.HttpClient | DatabaseServices
  >,
  { startedBy, archivesSource }: Pick<TakeoverAsk, "startedBy" | "archivesSource">,
  inherited: Inherited,
  agent: Agent,
  opening: Effect.Effect<void, E, R>,
): Effect.Effect<
  void,
  E | HostedRefusal,
  R | DatabaseServices | HttpClient.HttpClient | SandboxRegistry
> =>
  Effect.gen(function* () {
    const { from, rules } = inherited;

    if (from !== undefined && agent.startedFrom?.session !== undefined) {
      const checkouts = yield* checkoutsOn(agent.userId, agentPlaceOf(agent));

      const rekey = Option.map(checkouts, (each) => ({
        projectKey: claudeProjectKey(each.cwdOf(agent)),
        keptProjects: [RUNNER_TRANSCRIPTS.CODEX_PROJECT, RUNNER_TRANSCRIPTS.CURSOR_PROJECT],
      }));

      yield* hostedStoreOrUnavailable(
        copySessionEntries(
          { userId: from.source.userId, conversationId: from.source.conversationId },
          agent.conversationId,
          Option.getOrUndefined(rekey),
        ),
      );
    }

    yield* opening;

    if (from === undefined || !rules.stopsSource) return;
    const { source } = from;
    const stopped = yield* stoppedSource(agentSessions, source, startedBy?.id);

    if (!stopped || archivesSource === undefined || !runsInSandbox(source)) return;
    yield* archivedSource(agent.userId, source, archivesSource);
  });
