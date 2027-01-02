import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import {
  openTurnIdsOf,
  readMessageByClientId,
  type StoredMessageRecord,
  turnDelegationOf,
  turnsFollowedFrom,
} from "@repo/database/models/message-reads";
import { hasTurnAtWork } from "@repo/database/models/turn-state";
import { storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { TOPIC } from "@repo/database/sync/notification";
import { AGENT_PART, type AgentPart, agentPart } from "@repo/features/agent-parts";
import { VOICE_SPEAKER } from "@repo/features/agent-wire";
import { redactCredentialsKeepingPaths } from "@repo/features/credential-redaction";
import { callDescription, toolCallView } from "@repo/features/tool-call-model";
import { CALL_WORDS, moreFiles } from "@repo/features/turn-rows";
import { failureKind } from "@repo/runtime/effect";
import { hostMintedId } from "@repo/wire/host-ids";
import { type Cause, Deferred, Effect, Fiber, Option, Queue, Result, Stream } from "effect";
import { CODER } from "../agents/coder-host/bounds.js";
import { spokenLineChat } from "../agents/coder-host/manager-chat-line.js";
import { spokenLineMetadata } from "../agents/coder-host/spoken-line.js";
import { steerMemberWords } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { titleNativeAgent } from "../agents/native-events/native-title.js";
import {
  isSettledToolPartState,
  MESSAGE_CHANNEL,
  TURN_STATUS,
  TURN_UNFINISHED,
  type TurnStatus,
  type WireValue,
} from "../core.js";
import { Sync } from "../sync/watch.js";
import type { VoiceCallHolder, VoiceCallObserver } from "./voice-call-hold.js";
import {
  AGENT_TURN,
  type AgentTurnEvent,
  VOICE_INPUT,
  VOICE_OUTPUT,
  type VoiceInput,
  type VoiceOutput,
  voiceDelegations,
} from "./voice-delegation.js";

const VOICE_LINE_KIND = "voice-line";

interface AgentTarget {
  readonly userId: string;
  readonly conversationId: string;
}

function callLineKey(callId: string, eventId: string): string {
  return hostMintedId([VOICE_LINE_KIND, callId, eventId]);
}

function partOf(part: StoredMessageRecord["message"]["parts"][number]): AgentPart {
  // SAFETY: the store read the row back through its vocabulary (`readStoredUIMessages`), so each of its parts is JSON.
  return agentPart(part as WireValue);
}

function replyOf(record: StoredMessageRecord): string {
  const parts = record.message.parts.map((part) => partOf(part));

  const lastStep = parts.findLastIndex(
    (part) => part.kind === AGENT_PART.TOOL || part.kind === AGENT_PART.STEP_START,
  );

  return parts
    .slice(lastStep + 1)
    .flatMap((part) => (part.kind === AGENT_PART.TEXT ? [part.text] : []))
    .join("")
    .trim();
}

interface Followed {
  readonly since: Date;
  readonly open: readonly string[];
}

function turnEnded(status: TurnStatus): boolean {
  return !TURN_UNFINISHED.some((open) => open === status);
}

const followedFrom = Effect.fnUntraced(function* (target: AgentTarget, since: Date) {
  const turns = yield* turnsFollowedFrom(target, { since, open: yield* openTurnIdsOf(target) });
  const open = turns.filter((turn) => !turnEnded(turn.status)).map((turn) => turn.id);

  return { since, open } satisfies Followed;
});

const turnReply = Effect.fnUntraced(function* (target: AgentTarget, turnId: string) {
  const read = yield* readMessageByClientId(
    target.userId,
    target.conversationId,
    CODER_TOOL_SET,
    turnId,
  );

  if (!read.ok) {
    yield* Effect.logWarning(`a voice call's reply could not be read: ${read.refusal}`);

    return "";
  }

  const [journal] = read.value;

  return journal === undefined ? "" : replyOf(journal);
});

type ToolCall = Extract<AgentPart, { readonly kind: typeof AGENT_PART.TOOL }>;

function callWords({ tool, input }: ToolCall): string {
  const view = toolCallView({ tool, input, output: undefined });

  if ("files" in view) {
    return [CALL_WORDS[view.kind].verb, view.files[0], moreFiles(view.files)]
      .filter((words) => words !== undefined)
      .join(" ");
  }

  return callDescription(view) ?? `Used the ${tool} tool`;
}

function stepWords(call: ToolCall): string {
  const words = redactCredentialsKeepingPaths(callWords(call));

  return isSettledToolPartState(call.state) ? words : `${words} (running)`;
}

const latestStep = Effect.fnUntraced(function* (target: AgentTarget, turnId: string) {
  const read = yield* readMessageByClientId(
    target.userId,
    target.conversationId,
    CODER_TOOL_SET,
    turnId,
  );

  const parts = read.ok ? (read.value[0]?.message.parts ?? []) : [];
  const call = parts.map(partOf).findLast((part) => part.kind === AGENT_PART.TOOL);

  return call === undefined ? undefined : stepWords(call);
});

const steppedTurn = Effect.fnUntraced(function* (
  target: AgentTarget,
  callId: string,
  turnId: string,
  seen: Map<string, string | undefined>,
): Effect.fn.Return<AgentTurnEvent | undefined, StoreFailure, DatabaseServices> {
  const delegationId = Option.getOrUndefined(yield* turnDelegationOf(target, turnId, callId));

  if (delegationId === undefined) return undefined;
  const step = yield* latestStep(target, turnId);

  const changed = seen.has(turnId) && seen.get(turnId) !== step;
  seen.set(turnId, step);

  return changed && step !== undefined
    ? { kind: AGENT_TURN.PROGRESS, step, delegationId }
    : undefined;
});

const endedTurn = Effect.fnUntraced(function* (
  target: AgentTarget,
  callId: string,
  turn: { readonly id: string; readonly status: TurnStatus },
): Effect.fn.Return<AgentTurnEvent | undefined, StoreFailure, DatabaseServices> {
  const delegationId = Option.getOrUndefined(yield* turnDelegationOf(target, turn.id, callId));

  if (turn.status === TURN_STATUS.SETTLED) {
    const text = yield* turnReply(target, turn.id);

    if (text !== "") return { kind: AGENT_TURN.REPLY, text, delegationId };
  }

  if (delegationId === undefined) return undefined;

  switch (turn.status) {
    case TURN_STATUS.FAILED:
      return { kind: AGENT_TURN.FAILED, delegationId };
    case TURN_STATUS.CANCELED:
      return { kind: AGENT_TURN.STOPPED, delegationId };
    default:
      return { kind: AGENT_TURN.EMPTY, delegationId };
  }
});

const followed = Effect.fnUntraced(function* (
  target: AgentTarget,
  callId: string,
  from: Followed,
  offer: (event: AgentTurnEvent) => Effect.Effect<void>,
  working: VoiceCallHolder["agentWorking"],
) {
  const watch = yield* (yield* Sync).watch(
    [[TOPIC.CONVERSATION, target.conversationId]],
    CODER.MESSAGES_POLL,
  );

  const told = new Set<string>();
  const steps = new Map<string, string | undefined>();

  while (true) {
    for (const turn of yield* turnsFollowedFrom(target, from)) {
      if (turn.status === TURN_STATUS.RUNNING) {
        const progress = yield* steppedTurn(target, callId, turn.id, steps).pipe(
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning(`a voice call's progress was not read: ${failureKind(failure)}`),
              undefined,
            ),
          ),
        );

        if (progress !== undefined) yield* offer(progress);
      }

      if (!turnEnded(turn.status) || told.has(turn.id)) continue;
      told.add(turn.id);
      const event = yield* endedTurn(target, callId, turn);

      if (event !== undefined) yield* offer(event);
    }

    yield* working(yield* hasTurnAtWork(target.conversationId));

    yield* watch.next;
  }
}, Effect.scoped);

const handedOver = <A, E, R>(
  label: string,
  act: Effect.Effect<A, E, R>,
  refused: Effect.Effect<void>,
) =>
  act.pipe(
    Effect.asVoid,
    Effect.catch((failure) =>
      Effect.andThen(
        Effect.logWarning(`a voice call's ${label} was refused: ${failureKind(failure)}`),
        refused,
      ),
    ),
  );

interface CallNaming {
  heard: boolean;
  asks: number;
}

const namedAgent = (target: AgentTarget, callerId: string, agentId: string) =>
  Effect.gen(function* () {
    const found = yield* readAgent(callerId, agentId);

    if (Option.isNone(found)) return;
    yield* titleNativeAgent(target, found.value);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a voice call's agent was not named: ${failureKind(failure)}`),
    ),
  );

type RecordOutput = Extract<VoiceOutput, { readonly kind: typeof VOICE_OUTPUT.RECORD }>;

const persistRecord = Effect.fnUntraced(function* (
  holder: VoiceCallHolder,
  agent: Agent,
  target: AgentTarget,
  output: RecordOutput,
  naming: CallNaming,
) {
  const { call } = holder;
  const write = yield* storeWriter({ tools: CODER_TOOL_SET });

  const written = yield* write.recordVoiceLine(target, {
    key: output.id,
    callId: call.id,
    speaker: output.speaker,
    text: output.text,
    sender: { kind: MESSAGE_SENDER.MEMBER, userId: call.callerId },
    fromMs: output.fromMs,
    toMs: output.toMs,
  });

  if (Result.isFailure(written)) {
    yield* Effect.logWarning(`a voice call's line was refused: ${written.failure.refusal}`);
  }

  if (output.speaker === VOICE_SPEAKER.CALLER) naming.heard = true;

  if (
    output.speaker === VOICE_SPEAKER.VOICE &&
    agent.title === null &&
    naming.heard &&
    naming.asks < CODER.TITLE_TURNS
  ) {
    naming.heard = false;
    naming.asks += 1;
    yield* Effect.forkDetach(namedAgent(target, call.callerId, call.agentId));
  }
});

interface RecordBuffer {
  readonly enqueue: (output: RecordOutput) => Effect.Effect<void>;
  readonly flush: Effect.Effect<void>;
  readonly end: Effect.Effect<void>;
}

const carriedOut = Effect.fnUntraced(function* (
  holder: VoiceCallHolder,
  agent: Agent,
  output: VoiceOutput,
  records: RecordBuffer,
  refused: (delegationId: string) => Effect.Effect<void>,
) {
  const { call } = holder;

  if (output.kind === VOICE_OUTPUT.TELL) return yield* holder.send(output.event);

  switch (output.kind) {
    case VOICE_OUTPUT.RECORD:
      return yield* records.enqueue(output);

    case VOICE_OUTPUT.SEND: {
      yield* records.flush;
      const chat = yield* spokenLineChat(call.callerId, agent, output.lines.at(-1));

      yield* handedOver(
        "request",
        steerMemberWords(storeWriter({ tools: CODER_TOOL_SET }), call.callerId, agent, {
          text: output.text,
          clientKey: output.lines.at(-1) ?? output.delegationId,
          metadata: spokenLineMetadata({
            channel: MESSAGE_CHANNEL.VOICE,
            delegationId: output.delegationId,
          }),
          adopts: output.lines,
          ...(chat === undefined ? undefined : { chat }),
        }),
        refused(output.delegationId),
      );

      return;
    }
  }
});

export const voiceCallDelegations: VoiceCallObserver<
  | Effect.Services<ReturnType<typeof carriedOut>>
  | Effect.Services<ReturnType<typeof persistRecord>>
  | DatabaseServices
> = (holder, events) =>
  Effect.gen(function* () {
    const { call } = holder;
    const found = yield* readAgent(call.callerId, call.agentId);

    if (Option.isNone(found)) {
      yield* Effect.logWarning("a voice call's agent is gone; nothing it says is delegated");

      return yield* Effect.never;
    }

    const agent = found.value;
    const target: AgentTarget = { userId: agent.userId, conversationId: agent.conversationId };
    const from = yield* followedFrom(target, call.startedAt);
    const turns = yield* Queue.unbounded<AgentTurnEvent>();
    const offer = (event: AgentTurnEvent) => Effect.asVoid(Queue.offer(turns, event));

    const inputs: Stream.Stream<VoiceInput> = Stream.merge(
      Stream.map(events, (event) => ({ from: VOICE_INPUT.LIVE, body: event.body })),
      Stream.map(Stream.fromQueue(turns), (event) => ({ from: VOICE_INPUT.AGENT, event })),
      { haltStrategy: "left" },
    );

    const naming: CallNaming = { heard: false, asks: 0 };
    const pending = new Map<string, RecordOutput>();
    const signals = yield* Queue.unbounded<void, Cause.Done>();
    const flushers: Deferred.Deferred<void>[] = [];
    let writing = false;

    const resolveFlushers = Effect.gen(function* () {
      const waiting = flushers.splice(0, flushers.length);

      for (const done of waiting) yield* Deferred.succeed(done, undefined);
    });

    const drainPending = Effect.gen(function* () {
      writing = true;

      while (pending.size > 0) {
        const next = pending.entries().next().value;

        if (next === undefined) break;
        const [id, output] = next;
        pending.delete(id);

        yield* persistRecord(holder, agent, target, output, naming).pipe(
          Effect.catch((failure) =>
            Effect.logWarning(`a voice call's line was not saved: ${failureKind(failure)}`),
          ),
        );
      }
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          writing = false;
        }).pipe(Effect.andThen(resolveFlushers)),
      ),
    );

    const recording = yield* Effect.forkChild(
      Stream.fromQueue(signals).pipe(
        Stream.runForEach(() => drainPending),
        Effect.ensuring(drainPending),
      ),
    );

    const records: RecordBuffer = {
      enqueue: (output) =>
        Effect.suspend(() => {
          pending.set(output.id, output);

          return Effect.asVoid(Queue.offer(signals, undefined));
        }),
      flush: Effect.gen(function* () {
        if (pending.size === 0 && !writing) return;
        const done = yield* Deferred.make<void>();
        flushers.push(done);
        yield* Queue.offer(signals, undefined);
        yield* Deferred.await(done);
      }),
      end: Effect.andThen(Queue.end(signals), Fiber.join(recording)),
    };

    const carried = Stream.runForEach(
      voiceDelegations(inputs, {
        lineId: (eventId) => callLineKey(call.id, eventId),
      }),
      (output) =>
        carriedOut(holder, agent, output, records, (delegationId) =>
          offer({ kind: AGENT_TURN.REFUSED, delegationId }),
        ),
    ).pipe(Effect.ensuring(records.end));

    return yield* Effect.raceFirst(
      followed(target, call.id, from, offer, holder.agentWorking),
      carried,
    );
  });
