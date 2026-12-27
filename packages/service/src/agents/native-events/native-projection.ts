import type { CheckoutSnapshot, Harness } from "@repo/agent-runner/protocol";
import { nativeTurnId, reasoningItemId } from "@repo/database/models/ids";
import { connectionLostProviderOf, usageLimitAgentOf } from "@repo/features/agent-runtime-models";
import { CLAUDE_CODE_UNRECORDED_TOOL, UNKNOWN_TOOL } from "@repo/features/agent-tools";
import { integrationOfRemoteTool } from "@repo/features/integration-wire";
import {
  NOTHING_HEARD,
  thinkingActivity,
  thinkingHeard,
  toolActivity,
} from "@repo/features/turn-activity";
import { failureKind } from "@repo/runtime/effect";
import {
  isRecord,
  isWireString,
  type UnparsedWireValue,
  type WireValue,
  WireValueSchema,
} from "@repo/wire";
import type { CanonicalPartField, CanonicalToolCall, UsageLimitMove } from "@repo/wire/ui-messages";
import { Effect, Schema } from "effect";
import {
  addModelUsage,
  finishedSentencesOf,
  RUN_EVENT,
  RUN_STATUS,
  RUN_TURN_ORIGIN,
  type RunEvent,
  type RunEventBody,
  type RunStatus,
  type RunUsage,
  sessionKey,
  TURN_FAILURE,
  TURN_TRIGGER,
  type TurnFailure,
} from "../../core.js";
import { CODER_REFUSAL } from "../coder-host/bounds.js";
import {
  LIMIT_RESET,
  limitResetAt,
  NATIVE_ENDING,
  NATIVE_MOMENT,
  type NativeContextUsage,
  type NativeEnding,
  type NativeMoment,
  type NativeUsageWindow,
  PLAN_STATUS,
  type PlanStatus,
} from "./native-moments.js";

const UNRECORDED_TOOLS: ReadonlySet<string> = new Set(Object.values(CLAUDE_CODE_UNRECORDED_TOOL));

const REFUSED_STATUSES: ReadonlySet<PlanStatus> = new Set([
  PLAN_STATUS.INVALID,
  PLAN_STATUS.INELIGIBLE,
]);

const DraftSchema = Schema.Struct({
  completed: Schema.String,
  forming: Schema.String,
  told: Schema.Number,
});

type Draft = typeof DraftSchema.Type;

const EMPTY_DRAFT: Draft = { completed: "", forming: "", told: 0 };

const StepSchema = Schema.Struct({
  key: Schema.optionalKey(Schema.String),
  open: Schema.Boolean,
  draft: DraftSchema,
  reasoning: Schema.Number,
  thinking: Schema.optionalKey(Schema.String),
});

type Step = typeof StepSchema.Type;

const UsageSchema = Schema.Struct({
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cachedInputTokens: Schema.Number,
  reasoningTokens: Schema.Number,
  cacheWriteTokens: Schema.optionalKey(Schema.Number),
});

const SubagentSchema = Schema.Struct({
  callId: Schema.String,
  input: Schema.optionalKey(WireValueSchema),
  settled: Schema.optionalKey(Schema.Boolean),
});

const HeardThinkingSchema = Schema.Struct({
  line: Schema.String,
  heading: Schema.optionalKey(Schema.String),
});

const TurnSchema = Schema.Struct({
  id: Schema.String,
  openedAt: Schema.optionalKey(Schema.Number),
  told: Schema.Number,
  steps: Schema.Number,
  step: Schema.optionalKey(StepSchema),
  calls: Schema.Record(Schema.String, Schema.String),
  running: Schema.optionalKey(Schema.Record(Schema.String, Schema.Number)),
  labels: Schema.optionalKey(Schema.Record(Schema.String, Schema.NullOr(Schema.String))),
  heard: Schema.optionalKey(HeardThinkingSchema),
  activity: Schema.optionalKey(Schema.String),
  waiting: Schema.optionalKey(Schema.Boolean),
  reconnecting: Schema.optionalKey(Schema.Number),
  subagents: Schema.optionalKey(Schema.Record(Schema.String, SubagentSchema)),
  outOfMemory: Schema.optionalKey(Schema.Record(Schema.String, Schema.Number)),
  usage: Schema.optionalKey(UsageSchema),
  failure: Schema.optionalKey(Schema.String),
  refusal: Schema.optionalKey(Schema.Boolean),
  refusing: Schema.optionalKey(Schema.String),
  compactionFailed: Schema.optionalKey(Schema.String),
  limited: Schema.optionalKey(Schema.Boolean),
  refused: Schema.optionalKey(Schema.Boolean),
  planExcludesModel: Schema.optionalKey(Schema.Boolean),
  retrying: Schema.optionalKey(Schema.Boolean),
  sessionLost: Schema.optionalKey(Schema.Boolean),
  replayed: Schema.optionalKey(Schema.Boolean),
  servers: Schema.optionalKey(Schema.Array(Schema.String)),
  accounts: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});

type Turn = typeof TurnSchema.Type;

const NativeProjectionSchema = Schema.Struct({
  turn: Schema.optionalKey(TurnSchema),
  session: Schema.optionalKey(Schema.String),
  rateLimit: Schema.optionalKey(Schema.String),
  rateLimitResetsAt: Schema.optionalKey(Schema.Number),
  quotaResetsAt: Schema.optionalKey(Schema.Number),
  refused: Schema.optionalKey(Schema.Boolean),
  sessionLost: Schema.optionalKey(Schema.Boolean),
  metered: Schema.optionalKey(UsageSchema),
  keptAliveAt: Schema.optionalKey(Schema.Number),
  warm: Schema.optionalKey(Schema.Boolean),
  warmLaunch: Schema.optionalKey(Schema.Number),
  attachedLaunch: Schema.optionalKey(Schema.Number),
});

export type NativeProjection = typeof NativeProjectionSchema.Type;

const EMPTY_PROJECTION: NativeProjection = {};

const readProjection = Schema.decodeUnknownEffect(NativeProjectionSchema);

export function heldProjection(saved: WireValue | null): Effect.Effect<NativeProjection> {
  if (saved === null) return Effect.succeed(EMPTY_PROJECTION);

  return readProjection(saved).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logError(`a saved native projection did not decode: ${failureKind(failure)}`),
        EMPTY_PROJECTION,
      ),
    ),
  );
}

export function withTurnServers(
  state: NativeProjection,
  turnId: string,
  servers: readonly string[],
): NativeProjection {
  const turn = state.turn;

  if (turn === undefined || turn.id !== turnId || servers.length === 0) return state;

  return { ...state, turn: { ...turn, servers: [...servers] } };
}

export function withTurnAccounts(
  state: NativeProjection,
  turnId: string,
  accounts: Readonly<Record<string, string>>,
): NativeProjection {
  const turn = state.turn;

  if (turn === undefined || turn.id !== turnId || Object.keys(accounts).length === 0) return state;

  return { ...state, turn: { ...turn, accounts: { ...accounts } } };
}

function stampedInput(
  name: string | undefined,
  input: UnparsedWireValue,
  accounts: Readonly<Record<string, string>>,
): UnparsedWireValue {
  const provider = name === undefined ? undefined : integrationOfRemoteTool(name);

  if (provider === undefined || !isRecord(input) || !isWireString(input.remoteTool)) return input;
  const connection = isWireString(input.connection) ? input.connection : provider;
  const account = accounts[connection];

  return account === undefined ? input : { ...input, account };
}

export function withCallAccounts(
  state: NativeProjection,
  moments: readonly NativeMoment[],
  accounts: Readonly<Record<string, string>>,
): readonly NativeMoment[] {
  if (Object.keys(accounts).length === 0) return moments;

  const started = new Map(
    moments.flatMap((moment) =>
      moment.kind === NATIVE_MOMENT.TOOL_STARTED ? [[moment.callId, moment.name] as const] : [],
    ),
  );

  return moments.map((moment) => {
    if (moment.kind === NATIVE_MOMENT.TOOL_STARTED) {
      return { ...moment, input: stampedInput(moment.name, moment.input, accounts) };
    }

    if (moment.kind === NATIVE_MOMENT.TOOL_SETTLED && moment.input !== undefined) {
      const name = started.get(moment.callId) ?? state.turn?.calls[moment.callId];

      return { ...moment, input: stampedInput(name, moment.input, accounts) };
    }

    return moment;
  });
}

export function limitResetOrder(resets: {
  readonly named: number | undefined;
  readonly quota: number | undefined;
  readonly documented: number | undefined;
}): number | undefined {
  return resets.named ?? resets.quota ?? resets.documented;
}

function reopened(turn: Turn): Turn {
  const {
    failure: _failure,
    refusal: _refusal,
    refusing: _refusing,
    compactionFailed: _compaction,
    limited: _limited,
    waiting: _waiting,
    labels: _labels,
    heard: _heard,
    ...kept
  } = turn;

  return { ...kept, retrying: true };
}

export function turnServersOf(state: NativeProjection): readonly string[] {
  return state.turn?.servers ?? [];
}

export const NATIVE_WRITE = {
  ENQUEUE: "enqueue",
  EVENT: "event",
  TAKE_LINE: "take_line",
  SESSION: "session",
  TRANSCRIPT_BROKEN: "transcript_broken",
  COMPACTED: "compacted",
  PLAN_STATUS: "plan_status",
  PLAN_USAGE: "plan_usage",
  PLAN_USAGE_READ: "plan_usage_read",
  PLAN_MODELS_READ: "plan_models_read",
  CONTEXT: "context",
  FAILED: "failed",
  RETRY: "retry",
  WAIT: "wait",
  CARRY_ON: "carry_on",
  APPROVAL: "approval",
} as const;

export type NativeWrite =
  | { readonly kind: typeof NATIVE_WRITE.ENQUEUE; readonly turnId: string }
  | { readonly kind: typeof NATIVE_WRITE.EVENT; readonly event: RunEvent }
  | {
      readonly kind: typeof NATIVE_WRITE.TAKE_LINE;
      readonly turnId: string;
      readonly clientId: string;
      readonly snapshot?: CheckoutSnapshot | undefined;
    }
  | { readonly kind: typeof NATIVE_WRITE.SESSION; readonly sessionId: string }
  | { readonly kind: typeof NATIVE_WRITE.TRANSCRIPT_BROKEN; readonly sessionId: string }
  | { readonly kind: typeof NATIVE_WRITE.COMPACTED }
  | { readonly kind: typeof NATIVE_WRITE.CONTEXT; readonly usage: NativeContextUsage }
  | {
      readonly kind: typeof NATIVE_WRITE.FAILED;
      readonly turnId: string;
      readonly failure: TurnFailure;
      readonly detail: string;
      readonly expected: boolean;
      readonly refused: boolean;
      readonly unopened?: true;
    }
  | { readonly kind: typeof NATIVE_WRITE.RETRY; readonly turnId: string; readonly replay?: true }
  | { readonly kind: typeof NATIVE_WRITE.WAIT; readonly turnId: string; readonly until: number }
  | {
      readonly kind: typeof NATIVE_WRITE.CARRY_ON;
      readonly turnId: string;
      readonly lostSequence: number;
    }
  | {
      readonly kind: typeof NATIVE_WRITE.APPROVAL;
      readonly turnId: string | undefined;
      readonly message: WireValue;
    }
  | {
      readonly kind: typeof NATIVE_WRITE.PLAN_STATUS;
      readonly status: PlanStatus;
      readonly resetsAt?: number;
      readonly turnOpenedAt?: number;
    }
  | {
      readonly kind: typeof NATIVE_WRITE.PLAN_USAGE;
      readonly usedPercent: number;
      readonly windowMins?: number;
      readonly model?: string;
      readonly resetsAt?: number;
      readonly turnOpenedAt?: number;
    }
  | {
      readonly kind: typeof NATIVE_WRITE.PLAN_USAGE_READ;
      readonly windows: readonly NativeUsageWindow[];
    }
  | {
      readonly kind: typeof NATIVE_WRITE.PLAN_MODELS_READ;
      readonly models: readonly string[];
    };

export interface NativeProjectionContext {
  readonly conversationId: string;
  readonly sequence: number;
  readonly now: number;
  readonly attempt: number;
  readonly queuedTurnId: string | undefined;
  readonly model: string | undefined;
  readonly harness: Harness;
  readonly ownKey: boolean;
  readonly machineLogin?: boolean | undefined;
  readonly movedAfterLimit?: UsageLimitMove | undefined;
  readonly resetsBeside?: number | undefined;
  readonly canonicalCalls: ReadonlyMap<string, CanonicalToolCall>;
  readonly registered: (name: string) => boolean;
  readonly report: (message: string) => void;
}

export interface Projected {
  readonly state: NativeProjection;
  readonly writes: readonly NativeWrite[];
}

function joinedWords(head: string, tail: string): string {
  return head.length === 0 ? tail : `${head}\n${tail}`;
}

function tellable(draft: Draft): string {
  return draft.forming.length === 0
    ? draft.completed
    : finishedSentencesOf(joinedWords(draft.completed, draft.forming));
}

function withSettledSubagents(turn: Turn, callId: string): Turn {
  const held = turn.subagents;

  if (held === undefined) return turn;

  const subagents = Object.fromEntries(
    Object.entries(held).map(([key, subagent]) => [
      key,
      subagent.callId === callId ? { ...subagent, settled: true } : subagent,
    ]),
  );

  return { ...turn, subagents };
}

function withoutLabel(turn: Turn, callId: string): Turn {
  if (turn.labels?.[callId] === undefined) return turn;
  const { [callId]: _settled, ...labels } = turn.labels;

  return { ...turn, labels, heard: NOTHING_HEARD };
}

function activityOf(turn: Turn): string | undefined {
  if (turn.waiting === true || turn.retrying === true) return undefined;
  const calls = Object.entries(turn.labels ?? {});

  if (calls.length > 0) {
    const startedAt = (callId: string) => turn.running?.[callId] ?? 0;

    return calls
      .flatMap(([callId, label]) => (label === null ? [] : [{ label, at: startedAt(callId) }]))
      .reduce<{ label: string; at: number } | undefined>(
        (newest, each) => (newest === undefined || each.at >= newest.at ? each : newest),
        undefined,
      )?.label;
  }

  return turn.heard === undefined ? undefined : thinkingActivity(turn.heard);
}

function withSettledCall(turn: Turn, callId: string): Turn {
  const subagentsSettled = withSettledSubagents(withoutLabel(turn, callId), callId);
  const { outOfMemory, ...settled } = subagentsSettled;
  const { [callId]: _marked, ...stillKilled } = outOfMemory ?? {};
  const kept = outOfMemory === undefined ? settled : { ...settled, outOfMemory: stillKilled };

  if (kept.running === undefined) return kept;
  const { [callId]: _answered, ...running } = kept.running;

  return { ...kept, running };
}

type UnknownCallResult = { readonly name: string; readonly input: WireValue };

function unknownCall(called: string, input: UnparsedWireValue): UnknownCallResult {
  return {
    name: UNKNOWN_TOOL,
    input: input === undefined ? { name: called } : { name: called, input },
  };
}

function eventWrite(turn: Turn, conversationId: string, body: RunEventBody): NativeWrite {
  return {
    kind: NATIVE_WRITE.EVENT,
    event: {
      ...body,
      conversationId: sessionKey(conversationId),
      turnId: turn.id,
      sequence: turn.told + 1,
    },
  };
}

class Fold {
  state: NativeProjection;
  readonly writes: NativeWrite[] = [];
  readonly #context: NativeProjectionContext;

  constructor(state: NativeProjection, context: NativeProjectionContext) {
    this.state = state;
    this.#context = context;
  }

  #setTurn(turn: Turn | undefined): void {
    const { turn: _held, ...rest } = this.state;
    this.state = turn === undefined ? rest : { ...rest, turn };
  }

  #tell(turn: Turn, body: RunEventBody): Turn {
    this.writes.push(eventWrite(turn, this.#context.conversationId, body));

    return { ...turn, told: turn.told + 1 };
  }

  turn(): Turn {
    const held = this.state.turn;

    if (held !== undefined) return held;
    const { warm: _warm, warmLaunch: _warmLaunch, ...cold } = this.state;
    this.state = cold;

    const id =
      this.#context.queuedTurnId ??
      nativeTurnId(this.#context.conversationId, this.#context.sequence);

    this.writes.push({ kind: NATIVE_WRITE.ENQUEUE, turnId: id });

    const opened = this.#tell(
      { id, told: 0, steps: 0, calls: {}, running: {}, openedAt: this.#context.now },
      {
        kind: RUN_EVENT.TURN_STARTED,
        origin: RUN_TURN_ORIGIN.TYPED,
        trigger: TURN_TRIGGER.ASK,
        at: this.#context.now,
        attempt: this.#context.attempt,
      },
    );

    this.#setTurn(opened);

    return opened;
  }

  #drafted(turn: Turn, step: Step, whole: boolean): Turn {
    const { completed, forming } = step.draft;

    const text =
      whole && forming.length > 0 ? joinedWords(completed, forming) : tellable(step.draft);

    if (text.length <= step.draft.told) return { ...turn, step };

    const told = this.#tell(turn, {
      kind: RUN_EVENT.TEXT_DRAFTED,
      step: turn.steps,
      text,
    });

    return { ...told, step: { ...step, draft: { ...step.draft, told: text.length } } };
  }

  #closed(held: Turn): Turn {
    const turn = this.#thought(held);
    const step = turn.step;

    if (step === undefined) return turn;
    const told = this.#drafted(turn, step, true);

    return { ...told, step: { ...(told.step ?? step), open: false } };
  }

  #step(key: string | undefined): Turn {
    const turn = this.turn();
    const step = turn.step;

    if (step?.open === true && (key === undefined || step.key === undefined || step.key === key)) {
      if (key === undefined || step.key !== undefined) return turn;
      const keyed = { ...turn, step: { ...step, key } };
      this.#setTurn(keyed);

      return keyed;
    }

    const { waiting: _waiting, ...closed } = this.#closed(turn);
    const steps = closed.steps + 1;
    const opened = this.#tell({ ...closed, steps }, { kind: RUN_EVENT.STEP_STARTED, step: steps });
    const fresh = { open: true, draft: EMPTY_DRAFT, reasoning: 0 };
    const next: Turn = { ...opened, step: key === undefined ? fresh : { ...fresh, key } };
    this.#setTurn(next);

    return next;
  }

  #hear(text: string): void {
    const { waiting: _waiting, ...turn } = this.turn();
    this.#setTurn({ ...turn, heard: thinkingHeard(turn.heard ?? NOTHING_HEARD, text) });
  }

  #words(grow: (draft: Draft) => Draft): void {
    const { heard: _heard, ...turn } = this.#thought(this.#step(undefined));
    const step = turn.step;

    if (step === undefined) return;
    this.#setTurn(this.#drafted(turn, { ...step, draft: grow(step.draft) }, false));
  }

  #reasoning(text: string): void {
    const turn = this.#step(undefined);

    if (turn.step === undefined) return;
    this.#setTurn(this.#toldReasoning(turn, turn.step, text));
  }

  #toldReasoning(turn: Turn, step: Step, text: string): Turn {
    const id = reasoningItemId(this.#context.conversationId, turn.id, turn.steps, step.reasoning);

    const told = this.#tell(turn, {
      kind: RUN_EVENT.REASONING_COMPLETED,
      summary: text,
      item: { id, summary: text },
    });

    return { ...told, step: { ...step, reasoning: step.reasoning + 1 } };
  }

  #thinking(text: string): void {
    const turn = this.#step(undefined);
    const step = turn.step;

    if (step === undefined) return;
    this.#setTurn({ ...turn, step: { ...step, thinking: (step.thinking ?? "") + text } });
  }

  #thought(turn: Turn): Turn {
    const step = turn.step;

    if (step?.thinking === undefined) return turn;
    const { thinking, ...rest } = step;
    const text = thinking.trim();

    const told =
      text.length === 0 ? { ...turn, step: rest } : this.#toldReasoning(turn, rest, text);

    this.#setTurn(told);

    return told;
  }

  #openCallsSettled(
    moment: Extract<NativeMoment, { kind: typeof NATIVE_MOMENT.OPEN_CALLS_SETTLED }>,
  ): void {
    for (const callId of Object.keys(this.state.turn?.running ?? {})) {
      this.#toolSettled({
        kind: NATIVE_MOMENT.TOOL_SETTLED,
        callId,
        settlement: moment.settlement,
      });
    }
  }

  #toolStarted(moment: Extract<NativeMoment, { kind: typeof NATIVE_MOMENT.TOOL_STARTED }>): void {
    if (UNRECORDED_TOOLS.has(moment.name)) return;

    const { name, input }: { readonly name: string; readonly input: UnparsedWireValue } =
      this.#context.registered(moment.name) ? moment : unknownCall(moment.name, moment.input);

    const turn = this.#thought(this.#step(undefined));

    if (turn.calls[moment.callId] !== undefined) return;

    const told = this.#tell(turn, {
      kind: RUN_EVENT.TOOL_CALL_STARTED,
      callId: moment.callId,
      name,
      input,
      ...this.#canonical(moment.callId, moment.name),
    });

    const label = toolActivity(moment.summary) ?? null;

    const held = {
      ...told,
      calls: { ...told.calls, [moment.callId]: name },
      labels: { ...told.labels, [moment.callId]: label },
    };

    this.#setTurn(
      told.running === undefined
        ? held
        : { ...held, running: { ...told.running, [moment.callId]: this.#context.now } },
    );
  }

  #canonical(callId: string, name: string): CanonicalPartField {
    const { canonicalCalls } = this.#context;
    const canonical = canonicalCalls.get(callId) ?? canonicalCalls.get(name);

    return canonical === undefined ? {} : { canonical };
  }

  #outOfMemory(moment: Extract<NativeMoment, { kind: typeof NATIVE_MOMENT.OUT_OF_MEMORY }>): void {
    const turn = this.state.turn;

    if (turn?.calls[moment.callId] === undefined) return;
    this.#setTurn({
      ...turn,
      outOfMemory: { ...turn.outOfMemory, [moment.callId]: moment.memoryGb },
    });
  }

  #toolSettled(moment: Extract<NativeMoment, { kind: typeof NATIVE_MOMENT.TOOL_SETTLED }>): void {
    const turn = this.state.turn;
    const name = turn?.calls[moment.callId];

    if (turn === undefined || name === undefined) return;
    const memoryGb = turn.outOfMemory?.[moment.callId];

    this.#setTurn(
      this.#tell(withSettledCall(turn, moment.callId), {
        kind: RUN_EVENT.TOOL_CALL_SETTLED,
        callId: moment.callId,
        name,
        settlement:
          memoryGb === undefined
            ? moment.settlement
            : { ...moment.settlement, outOfMemory: { memoryGb } },
        ...(moment.input !== undefined && name !== UNKNOWN_TOOL
          ? { input: moment.input }
          : undefined),
        ...this.#canonical(moment.callId, name),
      }),
    );
  }

  #subagentRunning(
    moment: Extract<NativeMoment, { kind: typeof NATIVE_MOMENT.SUBAGENT_RUNNING }>,
  ): void {
    const turn = this.state.turn;

    if (turn?.calls[moment.callId] === undefined) return;

    if (turn.subagents?.[moment.key]?.settled === true) return;
    const { callId, input } = moment;
    const subagent = input === undefined ? { callId } : { callId, input };
    this.#setTurn({
      ...withoutLabel(turn, callId),
      subagents: { ...turn.subagents, [moment.key]: subagent },
    });
  }

  #subagentEnded(
    moment: Extract<NativeMoment, { kind: typeof NATIVE_MOMENT.SUBAGENT_ENDED }>,
  ): void {
    const turn = this.state.turn;
    const subagent = turn?.subagents?.[moment.key];

    if (turn === undefined || subagent === undefined || subagent.settled === true) return;
    const { callId, input } = subagent;
    this.#toolSettled({
      kind: NATIVE_MOMENT.TOOL_SETTLED,
      callId,
      settlement: moment.settlement,
      ...(input === undefined ? undefined : { input }),
    });
  }

  #endedTurn(
    moment: Extract<NativeMoment, { kind: typeof NATIVE_MOMENT.ENDED }>,
  ):
    | { readonly turn: Turn; readonly openedForEnd: boolean }
    | { readonly unopened: string }
    | undefined {
    const held = this.state.turn;

    if (held !== undefined) return { turn: held, openedForEnd: false };

    if (moment.launchFailed !== true || this.#warmHere()) return undefined;
    const queued = this.#context.queuedTurnId;

    if (queued === undefined) {
      this.#context.report(`A launch with no turn under way ended: ${moment.detail ?? "failed"}`);

      return undefined;
    }

    const { refused, sessionLost } = this.state;

    if (refused !== true && sessionLost !== true && moment.planExcludesModel !== true) {
      return { unopened: queued };
    }

    return { turn: this.turn(), openedForEnd: true };
  }

  #warmHere(): boolean {
    const { warm, warmLaunch } = this.state;

    return warm === true && warmLaunch === this.#context.attempt;
  }

  #ended(moment: Extract<NativeMoment, { kind: typeof NATIVE_MOMENT.ENDED }>): void {
    const ended = this.#endedTurn(moment);

    const {
      warm: _warm,
      warmLaunch: _warmLaunch,
      rateLimit,
      rateLimitResetsAt,
      quotaResetsAt,
      refused: launchRefused,
      sessionLost: launchSessionLost,
      ...cold
    } = this.state;

    this.state =
      moment.warm === true ? { ...cold, warm: true, warmLaunch: this.#context.attempt } : cold;

    if (ended === undefined) return;

    if ("unopened" in ended) {
      const detail = [moment.detail, rateLimit].filter((word) => word !== undefined).join("; ");
      this.writes.push({
        kind: NATIVE_WRITE.FAILED,
        turnId: ended.unopened,
        failure: TURN_FAILURE.RUNNER_LOST,
        detail,
        expected: rateLimit !== undefined,
        refused: false,
        unopened: true,
      });

      return;
    }

    let turn = this.#closed(ended.turn);

    if (this.#replayed(turn, moment.ending, launchSessionLost === true)) return;

    const resetsAt = limitResetOrder({
      named: rateLimitResetsAt,
      quota: quotaResetsAt,
      documented: undefined,
    });

    if (this.#retried(turn, ended.openedForEnd, moment.ending, resetsAt)) return;

    if (turn.limited === true && moment.ending !== NATIVE_ENDING.STOPPED) {
      turn = this.#limitNotice(turn, null);
    }

    const status = statusOf(moment.ending, turn.failure ?? turn.refusing);
    const failed = status === RUN_STATUS.FAILED;
    const refusal = turn.refusal === true || turn.refusing !== undefined;
    const refused = turn.refused === true || launchRefused === true;

    const planExcludesModel = turn.planExcludesModel === true || moment.planExcludesModel === true;

    const failure =
      ended.openedForEnd && !refused && !planExcludesModel
        ? TURN_FAILURE.RUNNER_LOST
        : turn.limited === true
          ? TURN_FAILURE.PLAN_LIMIT
          : refusal
            ? TURN_FAILURE.REFUSAL
            : TURN_FAILURE.MODEL;

    const credentialRefused = !refused
      ? undefined
      : this.#context.ownKey
        ? CODER_REFUSAL.ACCOUNT_KEY_REFUSED
        : this.#context.machineLogin === true
          ? CODER_REFUSAL.MACHINE_SIGNED_OUT
          : undefined;

    const detail = [
      credentialRefused,
      planExcludesModel ? CODER_REFUSAL.MODEL_NOT_IN_PLAN : undefined,
      moment.detail,
      turn.compactionFailed,
      turn.refusing,
      turn.failure,
      rateLimit,
    ]
      .filter((word) => word !== undefined)
      .join("; ");

    const model = this.#context.model;
    this.#tell(turn, {
      kind: RUN_EVENT.TURN_ENDED,
      status,
      ...(failed ? { failure } : undefined),
      ...(failed && detail.length > 0 ? { failureDetail: detail } : undefined),
      ...(turn.usage !== undefined ? { usage: turn.usage } : undefined),
      ...(turn.usage !== undefined && model !== undefined
        ? { usageByModel: [{ model, ...turn.usage }] }
        : undefined),
      responseIds: [],
      ...(moment.files === undefined ? undefined : { files: moment.files }),
      at: this.#context.now,
      attempt: this.#context.attempt,
    });

    if (failed) {
      this.writes.push({
        kind: NATIVE_WRITE.FAILED,
        turnId: turn.id,
        failure,
        detail,
        expected:
          turn.limited === true ||
          rateLimit !== undefined ||
          refusal ||
          planExcludesModel ||
          turn.reconnecting !== undefined,
        refused,
      });
    }

    this.#setTurn(undefined);
  }

  #limitNotice(turn: Turn, resetsAt: number | null, moved?: UsageLimitMove): Turn {
    return this.#tell(turn, {
      kind: RUN_EVENT.USAGE_LIMIT_REACHED,
      notice: {
        agent: usageLimitAgentOf(this.#context.harness),
        resetsAt,
        ...(moved === undefined ? undefined : { moved }),
      },
    });
  }

  #retried(
    turn: Turn,
    openedForEnd: boolean,
    ending: NativeEnding,
    resetsAt: number | undefined,
  ): boolean {
    if (turn.limited !== true || openedForEnd || ending === NATIVE_ENDING.STOPPED) return false;
    const moved = this.#context.movedAfterLimit;
    const resetsBeside = this.#context.ownKey ? undefined : this.#context.resetsBeside;
    const { now } = this.#context;

    const resets = [resetsAt, resetsBeside].flatMap((at) =>
      at === undefined || at <= now ? [] : [at],
    );

    const until = moved !== undefined || resets.length === 0 ? undefined : Math.min(...resets);

    if (moved === undefined && until === undefined) return false;
    turn = this.#limitNotice(turn, until ?? null, moved);

    this.#setTurn(reopened(turn));
    this.writes.push(
      until === undefined
        ? { kind: NATIVE_WRITE.RETRY, turnId: turn.id }
        : { kind: NATIVE_WRITE.WAIT, turnId: turn.id, until },
    );

    return true;
  }

  #replayed(turn: Turn, ending: NativeEnding, launchSessionLost: boolean): boolean {
    if ((turn.sessionLost !== true && !launchSessionLost) || turn.replayed === true) return false;

    if (ending === NATIVE_ENDING.STOPPED) return false;

    const { sessionLost: _lost, ...kept } = reopened(turn);
    this.#setTurn({ ...kept, replayed: true });
    this.writes.push({ kind: NATIVE_WRITE.RETRY, turnId: turn.id, replay: true });

    return true;
  }

  #usage(usage: RunUsage): void {
    const turn = this.turn();
    this.#setTurn({ ...turn, usage: addModelUsage(turn.usage, usage) });
  }

  #usageTotal(total: RunUsage): void {
    const grown = usageGrowth(this.state.metered, total);
    this.state = { ...this.state, metered: total };
    const turn = this.state.turn;

    if (turn === undefined || grown === undefined) return;
    this.#setTurn({ ...turn, usage: addModelUsage(turn.usage, grown) });
  }

  #result(moment: Extract<NativeMoment, { kind: typeof NATIVE_MOMENT.RESULT }>): void {
    const { failure, forbidden, planExcludesModel } = moment;
    this.#setTurn({
      ...settledModelTurn(this.#closed(this.turn()), failure),
      ...(forbidden === true && this.#context.ownKey ? { refused: true } : undefined),
      ...(planExcludesModel === true ? { planExcludesModel } : undefined),
    });
  }

  fold(moment: NativeMoment): void {
    switch (moment.kind) {
      case NATIVE_MOMENT.LINE_ACCEPTED: {
        const { retrying, ...turn } = this.turn();

        if (retrying !== undefined) this.#setTurn(turn);
        this.writes.push({
          kind: NATIVE_WRITE.TAKE_LINE,
          turnId: turn.id,
          clientId: moment.clientId,
          ...(moment.snapshot === undefined ? undefined : { snapshot: moment.snapshot }),
        });

        return;
      }

      case NATIVE_MOMENT.SESSION:
        if (this.state.session === moment.sessionId) return;
        this.state = { ...this.state, session: moment.sessionId };
        this.writes.push({ kind: NATIVE_WRITE.SESSION, sessionId: moment.sessionId });

        return;
      case NATIVE_MOMENT.TRANSCRIPT_BROKEN:
        this.writes.push({ kind: NATIVE_WRITE.TRANSCRIPT_BROKEN, sessionId: moment.sessionId });

        return;
      case NATIVE_MOMENT.SESSION_LOST: {
        const turn = this.state.turn;

        if (turn !== undefined) this.#setTurn({ ...turn, sessionLost: true });
        else this.state = { ...this.state, sessionLost: true };

        return;
      }

      case NATIVE_MOMENT.ACTIVE:
        this.turn();

        return;
      case NATIVE_MOMENT.STEP:
        this.#step(moment.key);

        return;
      case NATIVE_MOMENT.STEP_CLOSED: {
        const turn = this.state.turn;

        if (turn !== undefined) this.#setTurn(this.#closed(turn));

        return;
      }

      case NATIVE_MOMENT.TEXT_DELTA:
        this.#words((draft) => ({ ...draft, forming: draft.forming + moment.text }));

        return;
      case NATIVE_MOMENT.TEXT:
        this.#words((draft) => ({
          ...draft,
          completed: joinedWords(draft.completed, moment.text),
          forming: "",
        }));

        return;
      case NATIVE_MOMENT.REASONING:
        this.#hear(`\n${moment.text}\n`);
        this.#reasoning(moment.text);

        return;
      case NATIVE_MOMENT.REASONING_DELTA:
        this.#hear(moment.text);
        this.#thinking(moment.text);

        return;
      case NATIVE_MOMENT.THINKING_HEARD:
        this.#hear(moment.text);

        return;
      case NATIVE_MOMENT.OPEN_CALLS_SETTLED:
        this.#openCallsSettled(moment);

        return;
      case NATIVE_MOMENT.TOOL_STARTED:
        this.#toolStarted(moment);

        return;
      case NATIVE_MOMENT.TOOL_SETTLED:
        this.#toolSettled(moment);

        return;
      case NATIVE_MOMENT.OUT_OF_MEMORY:
        this.#outOfMemory(moment);

        return;
      case NATIVE_MOMENT.SUBAGENT_RUNNING:
        this.#subagentRunning(moment);

        return;
      case NATIVE_MOMENT.SUBAGENT_ENDED:
        this.#subagentEnded(moment);

        return;
      case NATIVE_MOMENT.USAGE:
        this.#usage(moment.usage);

        return;
      case NATIVE_MOMENT.USAGE_TOTAL:
        this.#usageTotal(moment.total);

        return;
      case NATIVE_MOMENT.CONTEXT:
        if (moment.usage.inputTokens > 0) {
          this.writes.push({ kind: NATIVE_WRITE.CONTEXT, usage: moment.usage });
        }

        return;
      case NATIVE_MOMENT.RESULT:
        this.#result(moment);

        return;
      case NATIVE_MOMENT.REFUSED: {
        const turn = this.turn();
        this.#setTurn({ ...turn, refusing: moment.detail });

        return;
      }

      case NATIVE_MOMENT.COMPACTED:
        this.writes.push({ kind: NATIVE_WRITE.COMPACTED });

        if (moment.notice !== undefined) {
          this.#setTurn(
            this.#tell(this.turn(), { kind: RUN_EVENT.COMPACTED, notice: moment.notice }),
          );
        }

        return;
      case NATIVE_MOMENT.GOAL:
        this.#setTurn(this.#tell(this.turn(), { kind: RUN_EVENT.GOAL, notice: moment.notice }));

        return;
      case NATIVE_MOMENT.COMPACTION_FAILED: {
        this.#context.report(moment.detail);
        const turn = this.state.turn;

        if (turn !== undefined) this.#setTurn({ ...turn, compactionFailed: moment.detail });

        return;
      }

      case NATIVE_MOMENT.NOTED:
        this.#context.report(moment.said);

        return;
      case NATIVE_MOMENT.RATE_LIMIT: {
        const { rateLimit: _held, rateLimitResetsAt: _resets, ...rest } = this.state;
        this.state = moment.refused
          ? {
              ...rest,
              rateLimit: moment.detail,
              ...(moment.resetsAt !== undefined
                ? { rateLimitResetsAt: moment.resetsAt }
                : undefined),
            }
          : rest;
        const turn = this.state.turn;

        if (!moment.refused && turn?.limited === true) {
          const { limited: _limited, ...lifted } = turn;
          this.#setTurn(lifted);
        }

        return;
      }

      case NATIVE_MOMENT.PLAN_USAGE: {
        const { kind: _kind, ...usage } = moment;
        const turnOpenedAt = this.state.turn?.openedAt;
        this.writes.push({
          kind: NATIVE_WRITE.PLAN_USAGE,
          ...usage,
          ...(turnOpenedAt !== undefined ? { turnOpenedAt } : undefined),
        });

        return;
      }

      case NATIVE_MOMENT.PLAN_USAGE_READ:
        this.writes.push({ kind: NATIVE_WRITE.PLAN_USAGE_READ, windows: moment.windows });

        return;
      case NATIVE_MOMENT.PLAN_MODELS_READ:
        this.writes.push({ kind: NATIVE_WRITE.PLAN_MODELS_READ, models: moment.models });

        return;
      case NATIVE_MOMENT.QUOTA_RESET:
        if (moment.resetsAt > this.#context.now) {
          this.state = { ...this.state, quotaResetsAt: moment.resetsAt };
        }

        return;
      case NATIVE_MOMENT.PLAN: {
        const keyResetsAt =
          moment.keyResets === undefined
            ? undefined
            : limitResetAt(moment.keyResets, this.#context.now);

        const resetsAt =
          moment.status === PLAN_STATUS.LIMIT_REACHED
            ? limitResetOrder({
                named: this.state.rateLimitResetsAt,
                quota: this.state.quotaResetsAt,
                documented: keyResetsAt,
              })
            : undefined;

        if (
          !this.#context.ownKey &&
          moment.keyResets?.kind === LIMIT_RESET.STATED &&
          resetsAt !== undefined
        ) {
          this.state = { ...this.state, quotaResetsAt: resetsAt };
        }

        const turnOpenedAt = this.state.turn?.openedAt;
        const turn = this.state.turn;

        if (turn !== undefined && moment.status === PLAN_STATUS.LIMIT_REACHED) {
          this.#setTurn({ ...turn, limited: true });
        } else if (moment.status === PLAN_STATUS.VERIFIED) {
          const { refused: _refused, ...verifiedState } = this.state;
          this.state = verifiedState;

          if (turn !== undefined) {
            const { limited: _limited, ...verified } = turn;
            this.#setTurn(verified);
          }
        } else if (REFUSED_STATUSES.has(moment.status)) {
          if (turn !== undefined) this.#setTurn({ ...turn, refused: true });
          else this.state = { ...this.state, refused: true };
        }

        this.writes.push({
          kind: NATIVE_WRITE.PLAN_STATUS,
          status: moment.status,
          ...(resetsAt !== undefined ? { resetsAt } : undefined),
          ...(turnOpenedAt !== undefined ? { turnOpenedAt } : undefined),
        });

        return;
      }

      case NATIVE_MOMENT.WAITING: {
        const turn = this.state.turn;

        if (turn !== undefined) this.#setTurn({ ...this.#closed(turn), waiting: true });

        return;
      }

      case NATIVE_MOMENT.CONNECTION_LOST: {
        const turn = this.state.turn;

        if (turn === undefined || turn.reconnecting !== undefined) return;
        const { failure: _failure, ...kept } = this.#closed(turn);

        const told = this.#tell(kept, {
          kind: RUN_EVENT.CONNECTION_LOST,
          notice: { provider: connectionLostProviderOf(this.#context.harness), restoredAt: null },
        });

        this.#setTurn({ ...told, reconnecting: told.told });

        return;
      }

      case NATIVE_MOMENT.CONNECTION_RESTORED: {
        const turn = this.state.turn;

        if (turn === undefined || turn.reconnecting === undefined) return;
        const { reconnecting, ...kept } = turn;

        const told = this.#tell(kept, {
          kind: RUN_EVENT.CONNECTION_RESTORED,
          lostSequence: reconnecting,
          restoredAt: this.#context.now,
        });

        this.#setTurn(told);

        if (moment.carryOn) {
          this.writes.push({
            kind: NATIVE_WRITE.CARRY_ON,
            turnId: turn.id,
            lostSequence: reconnecting,
          });
        }

        return;
      }

      case NATIVE_MOMENT.ENDED:
        this.#ended(moment);

        return;
    }
  }
}

type Usage = typeof UsageSchema.Type;

function usageGrowth(before: Usage | undefined, total: Usage): RunUsage | undefined {
  const grown = {
    inputTokens: total.inputTokens - (before?.inputTokens ?? 0),
    outputTokens: total.outputTokens - (before?.outputTokens ?? 0),
    cachedInputTokens: total.cachedInputTokens - (before?.cachedInputTokens ?? 0),
    reasoningTokens: total.reasoningTokens - (before?.reasoningTokens ?? 0),
    cacheWriteTokens: (total.cacheWriteTokens ?? 0) - (before?.cacheWriteTokens ?? 0),
  };

  const counts = Object.values(grown);

  if (counts.some((count) => count < 0)) return total;

  return counts.some((count) => count > 0) ? grown : undefined;
}

function settledModelTurn(turn: Turn, failure: string | undefined): Turn {
  const { failure: _held, refusal: _was, refusing, compactionFailed, ...rest } = turn;

  if (refusing === undefined && failure === undefined) return rest;
  const words = [compactionFailed, refusing, failure].filter((word) => word !== undefined);

  return {
    ...rest,
    failure: words.join("; "),
    ...(refusing === undefined ? undefined : { refusal: true }),
  };
}

function statusOf(ending: NativeEnding, failure: string | undefined): RunStatus {
  switch (ending) {
    case NATIVE_ENDING.DONE:
      return failure === undefined ? RUN_STATUS.SUCCEEDED : RUN_STATUS.FAILED;
    case NATIVE_ENDING.STOPPED:
      return RUN_STATUS.CANCELED;
    case NATIVE_ENDING.FAILED:
      return RUN_STATUS.FAILED;
  }
}

export function turnProgressed(applied: number, state: NativeProjection): boolean {
  if (applied > 0) return true;
  const turn = state.turn;

  if (turn === undefined) return false;

  if (turn.running === undefined || turn.waiting === true || turn.reconnecting !== undefined) {
    return true;
  }

  return Object.keys(turn.running).length > 0;
}

export function projectMoments(
  state: NativeProjection,
  moments: readonly NativeMoment[],
  context: NativeProjectionContext,
): Projected {
  const fold = new Fold(state, context);

  for (const moment of moments) fold.fold(moment);

  return { state: fold.state, writes: fold.writes };
}

export function activityTold(state: NativeProjection, conversationId: string): Projected {
  const { turn } = state;

  if (turn === undefined) return { state, writes: [] };
  const { activity: told, ...rest } = turn;
  const activity = activityOf(turn);

  if (activity === told) return { state, writes: [] };

  return {
    state: {
      ...state,
      turn: {
        ...rest,
        told: turn.told + 1,
        ...(activity === undefined ? undefined : { activity }),
      },
    },
    writes: [
      eventWrite(turn, conversationId, {
        kind: RUN_EVENT.ACTIVITY_CHANGED,
        activity: activity ?? null,
      }),
    ],
  };
}
