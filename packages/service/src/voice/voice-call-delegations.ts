import type { DatabaseServices } from "@repo/database/core/query";
import { readAgentQueue } from "@repo/database/models/agent-queue-store";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import {
  latestTurnsOf,
  listCallLines,
  listMessagesPast,
  type MessageCursor,
  messageCursorNow,
  readMessageByClientId,
  type StoredMessageRecord,
} from "@repo/database/models/message-reads";
import { saveVoiceCallState, type VoiceCallRow } from "@repo/database/models/voice-calls";
import { type AwaitingLineMetadata, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { TOPIC } from "@repo/database/sync/notification";
import { AGENT_PART, type AgentPart, agentPart } from "@repo/features/agent-parts";
import { QUEUE_CHANGE, VOICE_SPEAKER } from "@repo/features/agent-wire";
import { toolCallView } from "@repo/features/tool-call-model";
import { callLine } from "@repo/features/turn-rows";
import { failureKind } from "@repo/runtime/effect";
import { hostMintedId } from "@repo/wire/host-ids";
import { Effect, Option, Queue, Result, Stream } from "effect";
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
  TURN_OPEN,
  type WireValue,
} from "../core.js";
import { Sync } from "../sync/watch.js";
import type { VoiceCallHolder, VoiceCallObserver } from "./voice-call-holder.js";
import {
  AGENT_TURN,
  type AgentTurnEvent,
  type StoredVoiceLine,
  VOICE_INPUT,
  VOICE_OUTPUT,
  type VoiceCallStart,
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

function lineFieldsOf(metadata: StoredMessageMetadata | undefined) {
  return metadata !== undefined && "line_key" in metadata ? metadata : undefined;
}

function delegationOf(metadata: StoredMessageMetadata | AwaitingLineMetadata | undefined) {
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

function wordsOf(record: StoredMessageRecord): string {
  return record.message.parts
    .flatMap((part) => {
      const read = partOf(part);

      return read.kind === AGENT_PART.TEXT ? [read.text] : [];
    })
    .join("");
}

function storedLineOf(
  record: StoredMessageRecord,
  queuedLines: ReadonlySet<string>,
): StoredVoiceLine | undefined {
  const fields = lineFieldsOf(metadataOf(record));
  const key = fields?.line_key;

  if (fields === undefined || key === undefined) return undefined;

  return {
    speaker: record.message.role === MESSAGE_ROLE.USER ? VOICE_SPEAKER.CALLER : VOICE_SPEAKER.VOICE,
    id: key,
    text: wordsOf(record),
    fromMs: fields.from_ms,
    toMs: fields.to_ms,
    eventId: fields.event_id,
    delegated: fields.delegation_id !== undefined || queuedLines.has(key),
  };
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
    const line = callLine(view.kind, view.subject, view.description);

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
  return TURN_OPEN.some((open) => open === status);
}

const agentWorking = (target: AgentTarget) =>
  Effect.map(latestTurnsOf(target.userId, [target.conversationId]), (turns) => {
    return standsOpen(turns.get(target.conversationId)?.status);
  });

const callStart = Effect.fnUntraced(function* (call: VoiceCallRow, target: AgentTarget) {
  const read = yield* listCallLines(target.userId, target.conversationId, call.id, CODER_TOOL_SET);

  if (!read.ok)
    yield* Effect.logWarning("a voice call's stored lines did not read; the loop starts afresh");
  const queue = yield* readAgentQueue(call.callerId, call.agentId);
  const queued = Option.match(queue, { onNone: () => [], onSome: (standing) => standing.messages });
  const queuedLines = new Set(queued.flatMap((message) => message.line?.adopts ?? []));

  const queuedDelegations = queued.flatMap((message) => {
    const delegationId = delegationOf(message.line?.metadata);

    return delegationId === undefined ? [] : [delegationId];
  });

  const records = read.ok ? read.value : [];
  const lines = records.flatMap((record) => storedLineOf(record, queuedLines) ?? []);

  const handedOn = records.flatMap((record) => {
    const delegationId = delegationOf(metadataOf(record));

    return delegationId === undefined ? [] : [delegationId];
  });

  const working = yield* agentWorking(target);

  const start: VoiceCallStart = {
    agentWorking: working,
    answering: working ? (handedOn.at(-1) ?? null) : null,
    lineId: (eventId) => callLineKey(call.id, eventId),
    lines,
    delegations: new Set([...handedOn, ...queuedDelegations]),
  };

  return start;
});

const toldFrom = Effect.fnUntraced(function* (holder: VoiceCallHolder, target: AgentTarget) {
  const { call } = holder;

  if (call.toldSeq !== null) return Option.some(call.toldSeq);
  const turns = yield* latestTurnsOf(target.userId, [target.conversationId]);
  const turn = turns.get(target.conversationId);
  const now = yield* messageCursorNow(target.userId, target.conversationId);
  let told = now.seq;

  if (turn !== undefined && standsOpen(turn.status)) {
    const journal = yield* readMessageByClientId(
      target.userId,
      target.conversationId,
      CODER_TOOL_SET,
      turn.id,
    );

    const [row] = journal.ok ? journal.value : [];

    if (row !== undefined) told = row.seq - 1;
  }

  const kept = yield* saveVoiceCallState(call.id, call.leaseEpoch, { toldSeq: told });

  return kept ? Option.some(told) : Option.none<number>();
});

const followed = Effect.fnUntraced(function* (
  holder: VoiceCallHolder,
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

      if (!(yield* saveVoiceCallState(holder.call.id, holder.call.leaseEpoch, { toldSeq: told }))) {
        return;
      }

      const reply = replyOf(record);

      if (reply !== "") yield* offer({ kind: AGENT_TURN.REPLY, text: reply });
      yield* offer({ kind: AGENT_TURN.ENDED });
    }

    first = false;

    if (records.length < PAGE_ROWS) yield* watch.next;
  }
}, Effect.scoped);

const refusedLogged = <A, E, R>(label: string, act: Effect.Effect<A, E, R>) =>
  act.pipe(
    Effect.asVoid,
    Effect.catch((failure) =>
      Effect.logWarning(`a voice call's ${label} was refused: ${failureKind(failure)}`),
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

const carriedOut = Effect.fnUntraced(function* (
  holder: VoiceCallHolder,
  agent: Agent,
  target: AgentTarget,
  output: VoiceOutput,
  naming: CallNaming,
) {
  const { call } = holder;

  if (output.kind === VOICE_OUTPUT.TELL) return yield* holder.send(output.event);

  if (!(yield* holder.holds)) return false;

  switch (output.kind) {
    case VOICE_OUTPUT.RECORD: {
      const write = yield* storeWriter({ tools: CODER_TOOL_SET });

      const written = yield* write.recordVoiceLine(target, {
        key: output.id,
        callId: call.id,
        speaker: output.speaker,
        text: output.text,
        sender: { kind: MESSAGE_SENDER.MEMBER, userId: call.callerId },
        fromMs: output.fromMs,
        toMs: output.toMs,
        eventId: output.eventId,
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

      return true;
    }

    case VOICE_OUTPUT.SEND: {
      const chat = yield* spokenLineChat(call.callerId, agent, output.lines.at(-1));

      yield* refusedLogged(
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
      );

      return true;
    }

    case VOICE_OUTPUT.QUEUE: {
      const chat = yield* spokenLineChat(call.callerId, agent, output.lines.at(-1));

      yield* refusedLogged(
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
      );

      return true;
    }
  }
});

export const voiceCallDelegations: VoiceCallObserver<
  Effect.Services<ReturnType<typeof carriedOut>> | DatabaseServices
> = (holder) =>
  Effect.gen(function* () {
    const { call } = holder;
    const found = yield* readAgent(call.callerId, call.agentId);

    if (Option.isNone(found)) {
      yield* Effect.logWarning("a voice call's agent is gone; nothing it says is delegated");

      return { observe: () => Effect.void, beside: Effect.never };
    }

    const agent = found.value;
    const target: AgentTarget = { userId: agent.userId, conversationId: agent.conversationId };
    const start = yield* callStart(call, target);
    const told = yield* toldFrom(holder, target);
    const inputs = yield* Queue.unbounded<VoiceInput>();
    const offer = (input: VoiceInput) => Effect.asVoid(Queue.offer(inputs, input));

    const naming: CallNaming = { heard: false, asks: 0 };

    const carried = Stream.runForEachWhile(
      voiceDelegations(Stream.fromQueue(inputs), start),
      (output) =>
        carriedOut(holder, agent, target, output, naming).pipe(
          Effect.tap((holds) =>
            holds
              ? Effect.void
              : Effect.logWarning(
                  `a voice call's lease was lost at a ${output.kind}; nothing more is recorded`,
                ),
          ),
          Effect.onInterrupt(() =>
            Effect.logWarning(`a voice call's ${output.kind} was cut off unfinished`),
          ),
        ),
    );

    return {
      observe: (event) => offer({ from: VOICE_INPUT.LIVE, body: event.body }),
      beside: Option.match(told, {
        onNone: () => Effect.void,
        onSome: (from) =>
          Effect.raceFirst(
            followed(holder, target, from, (event) => offer({ from: VOICE_INPUT.AGENT, event })),
            carried,
          ),
      }),
    };
  });
