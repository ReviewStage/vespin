import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import {
  latestTurnOf,
  listMessagesPast,
  type MessageCursor,
  messageCursorNow,
  readMessageByClientId,
  type StoredMessageRecord,
} from "@repo/database/models/message-reads";
import { storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { TOPIC } from "@repo/database/sync/notification";
import { AGENT_PART, type AgentPart, agentPart } from "@repo/features/agent-parts";
import { QUEUE_CHANGE, VOICE_SPEAKER } from "@repo/features/agent-wire";
import { callDescription, toolCallView } from "@repo/features/tool-call-model";
import { callLine } from "@repo/features/turn-rows";
import { failureKind } from "@repo/runtime/effect";
import { hostMintedId } from "@repo/wire/host-ids";
import { type Cause, Deferred, Effect, Fiber, Option, Queue, Result, Stream } from "effect";
import { CODER } from "../agents/coder-host/bounds.js";
import { spokenLineChat } from "../agents/coder-host/manager-chat-line.js";
import { changeAgentQueue } from "../agents/coder-host/queue-change.js";
import { spokenLineMetadata } from "../agents/coder-host/spoken-line.js";
import { steerMemberWords } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { titleNativeAgent } from "../agents/native-events/native-title.js";
import {
  MESSAGE_AUTHOR,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  type StoredMessageMetadata,
  TURN_UNFINISHED,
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

const PAGE_ROWS = 200;

interface AgentTarget {
  readonly userId: string;
  readonly conversationId: string;
}

function callLineKey(callId: string, eventId: string): string {
  return hostMintedId([VOICE_LINE_KIND, callId, eventId]);
}

function metadataOf(record: StoredMessageRecord): StoredMessageMetadata | undefined {
  return "metadata" in record.message ? record.message.metadata : undefined;
}

function delegationOf(metadata: StoredMessageMetadata | undefined) {
  return metadata !== undefined && "delegation_id" in metadata ? metadata.delegation_id : undefined;
}

function partOf(part: StoredMessageRecord["message"]["parts"][number]): AgentPart {
  // SAFETY: the store read the row back through its vocabulary (`readStoredUIMessages`), so each of its parts is JSON.
  return agentPart(part as WireValue);
}

function spokenOnCall(record: StoredMessageRecord): boolean {
  const metadata = metadataOf(record);

  return (
    metadata !== undefined && "channel" in metadata && metadata.channel === MESSAGE_CHANNEL.VOICE
  );
}

function journalOf(record: StoredMessageRecord): string | undefined {
  const metadata = metadataOf(record);

  const byModel =
    record.message.role === MESSAGE_ROLE.ASSISTANT &&
    metadata !== undefined &&
    "author" in metadata &&
    metadata.author === MESSAGE_AUTHOR.MODEL;

  return byModel ? record.turnId : undefined;
}

function toolCallsOf(record: StoredMessageRecord): readonly { id: string; step: string }[] {
  return record.message.parts.flatMap((part) => {
    const read = partOf(part);

    if (read.kind !== AGENT_PART.TOOL) return [];
    const view = toolCallView({ tool: read.tool, input: read.input, output: read.output });
    const line = callLine(view.kind, view.subject, callDescription(view));

    return [{ id: read.callId, step: [line.verb, line.subject].filter(Boolean).join(" ") }];
  });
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

function standsOpen(status: string | undefined): boolean {
  return TURN_UNFINISHED.some((open) => open === status);
}

const agentWorking = (target: AgentTarget) =>
  Effect.map(latestTurnOf(target.userId, target.conversationId), (turn) =>
    standsOpen(turn?.status),
  );

const toldFrom = Effect.fnUntraced(function* (target: AgentTarget) {
  const turn = yield* latestTurnOf(target.userId, target.conversationId);
  const now = yield* messageCursorNow(target.userId, target.conversationId);

  if (turn === undefined || !standsOpen(turn.status)) return now.seq;

  const journal = yield* readMessageByClientId(
    target.userId,
    target.conversationId,
    CODER_TOOL_SET,
    turn.id,
  );

  const [row] = journal.ok ? journal.value : [];

  return row === undefined ? now.seq : row.seq - 1;
});

const followed = Effect.fnUntraced(function* (
  target: AgentTarget,
  from: number,
  offer: (event: AgentTurnEvent) => Effect.Effect<void>,
) {
  let told = from;

  const watch = yield* (yield* Sync).watch(
    [[TOPIC.CONVERSATION, target.conversationId]],
    CODER.MESSAGES_POLL,
  );

  const now = yield* messageCursorNow(target.userId, target.conversationId);
  let cursor: MessageCursor = { seq: told, revision: now.revision };
  const started = new Set<string>();
  const stepped = new Set<string>();
  const delegationOfTurn = new Map<string, string>();
  let first = true;

  while (true) {
    const page = yield* listMessagesPast(
      target.userId,
      target.conversationId,
      CODER_TOOL_SET,
      cursor,
    );

    cursor = page.cursor;
    const records = page.read.ok ? page.read.value : [];

    for (const record of records) {
      if (spokenOnCall(record)) {
        const delegationId = delegationOf(metadataOf(record));

        if (record.turnId !== undefined && delegationId !== undefined) {
          delegationOfTurn.set(record.turnId, delegationId);
        }

        continue;
      }

      const turnId = journalOf(record);

      if (turnId === undefined) continue;

      if (record.finishedAt === undefined && !started.has(record.id)) {
        started.add(record.id);
        const delegationId = delegationOfTurn.get(turnId);
        yield* offer({
          kind: AGENT_TURN.STARTED,
          ...(delegationId === undefined ? undefined : { delegationId }),
        });
      }

      for (const call of toolCallsOf(record)) {
        if (stepped.has(call.id)) continue;
        stepped.add(call.id);

        if (!first && record.finishedAt === undefined) {
          yield* offer({ kind: AGENT_TURN.PROGRESS, step: call.step });
        }
      }

      if (record.finishedAt === undefined || record.seq <= told) continue;
      told = record.seq;
      const reply = replyOf(record);

      if (reply !== "") yield* offer({ kind: AGENT_TURN.REPLY, text: reply });
      yield* offer({ kind: AGENT_TURN.ENDED });
    }

    first = false;

    if (records.length < PAGE_ROWS) yield* watch.next;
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

    case VOICE_OUTPUT.QUEUE: {
      yield* records.flush;
      const chat = yield* spokenLineChat(call.callerId, agent, output.lines.at(-1));

      yield* handedOver(
        "queued request",
        changeAgentQueue(
          call.callerId,
          agent,
          {
            change: QUEUE_CHANGE.ADD,
            id: output.lines.at(-1) ?? callLineKey(call.id, output.delegationId),
            text: output.text,
            channel: MESSAGE_CHANNEL.VOICE,
            delegationId: output.delegationId,
            lines: output.lines,
          },
          chat,
        ),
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
    const working = yield* agentWorking(target);
    const told = yield* toldFrom(target);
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
        agentWorking: working,
        lineId: (eventId) => callLineKey(call.id, eventId),
      }),
      (output) =>
        carriedOut(holder, agent, output, records, (delegationId) =>
          offer({ kind: AGENT_TURN.REFUSED, delegationId }),
        ),
    ).pipe(Effect.ensuring(records.end));

    return yield* Effect.raceFirst(followed(target, told, offer), carried);
  });
