import {
  isRecord,
  isWireNumber,
  MESSAGE_AUTHOR,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  type WireRecord,
} from "@repo/wire";
import { Predicate } from "effect";
import {
  AGENT_SENDER,
  type AgentSender,
  type AgentStandingCall,
  type AgentTranscriptMessage,
} from "./agent-wire.js";

const CALL_SPEAKER = {
  CALLER: "caller",
  VOICE: "voice",
} as const;

type CallSpeaker = (typeof CALL_SPEAKER)[keyof typeof CALL_SPEAKER];

export interface SpokenLine {
  readonly speaker: CallSpeaker;
  readonly callId: string;
  readonly fromMs: number | undefined;
  readonly toMs: number | undefined;
}

type Row = Pick<AgentTranscriptMessage, "role" | "metadata">;

function offsetOf(metadata: WireRecord, key: string): number | undefined {
  const value = metadata[key];

  return isWireNumber(value) && value >= 0 ? value : undefined;
}

export function spokenLineOf(message: Row): SpokenLine | undefined {
  const { metadata } = message;

  if (!isRecord(metadata) || metadata.channel !== MESSAGE_CHANNEL.VOICE) return undefined;
  const callId = metadata.voice_session_id;

  if (!Predicate.isString(callId)) return undefined;

  const at = { callId, fromMs: offsetOf(metadata, "from_ms"), toMs: offsetOf(metadata, "to_ms") };

  if (message.role === MESSAGE_ROLE.USER) return { speaker: CALL_SPEAKER.CALLER, ...at };

  return message.role === MESSAGE_ROLE.ASSISTANT && metadata.author === MESSAGE_AUTHOR.VOICE_MODEL
    ? { speaker: CALL_SPEAKER.VOICE, ...at }
    : undefined;
}

export function isVoiceLine(message: Row): boolean {
  return spokenLineOf(message)?.speaker === CALL_SPEAKER.VOICE;
}

export function isAgentTurn(message: Row): boolean {
  return message.role === MESSAGE_ROLE.ASSISTANT && !isVoiceLine(message);
}

export interface CallSpan {
  readonly callId: string;
  readonly caller: AgentSender | undefined;
  readonly startedAt: number | undefined;
  readonly lengthMs: number | undefined;
  readonly opensIn: string | undefined;
  readonly closesIn: string | undefined;
}

interface PlacedRow {
  readonly message: AgentTranscriptMessage;
  readonly arrived: readonly AgentTranscriptMessage[];
}

export const CALL_ITEM = {
  START: "start",
  ROW: "row",
  END: "end",
} as const;

type CallItem =
  | { readonly kind: typeof CALL_ITEM.START; readonly span: CallSpan }
  | { readonly kind: typeof CALL_ITEM.END; readonly span: CallSpan }
  | { readonly kind: typeof CALL_ITEM.ROW; readonly message: AgentTranscriptMessage };

interface HeldSpan {
  opensIn: string;
  closesIn: string;
  callerLine?: AgentTranscriptMessage;
  firstAt?: number;
  lastAt?: number;
  endMs?: number;
}

function latest(held: number | undefined, next: number | undefined): number | undefined {
  if (next === undefined) return held;

  return held === undefined ? next : Math.max(held, next);
}

function callerOfRow(standing: AgentStandingCall): AgentSender {
  return { name: "", kind: AGENT_SENDER.MEMBER, userId: standing.callerId };
}

function openingSpan(standing: AgentStandingCall): CallSpan {
  return {
    callId: standing.callId,
    caller: callerOfRow(standing),
    startedAt: standing.startedAt,
    lengthMs: undefined,
    opensIn: undefined,
    closesIn: undefined,
  };
}

function spanOf(callId: string, held: HeldSpan, standing: AgentStandingCall | undefined): CallSpan {
  const walled =
    held.firstAt === undefined || held.lastAt === undefined
      ? undefined
      : held.lastAt - held.firstAt;

  const rowCaller = standing === undefined ? undefined : callerOfRow(standing);

  return {
    callId,
    caller: held.callerLine?.sentBy ?? rowCaller,
    startedAt: standing?.startedAt ?? held.firstAt,
    lengthMs: held.endMs ?? walled,
    opensIn: held.opensIn,
    closesIn: held.closesIn,
  };
}

function spansOf(
  rows: readonly PlacedRow[],
  standing: ReadonlyMap<string, AgentStandingCall>,
): ReadonlyMap<string, CallSpan> {
  const spans = new Map<string, HeldSpan>();

  for (const { message: row, arrived } of rows) {
    for (const line of [row, ...arrived]) {
      const spoken = spokenLineOf(line);

      if (spoken === undefined) continue;

      const held = spans.get(spoken.callId) ?? { opensIn: row.id, closesIn: row.id };
      spans.set(spoken.callId, held);
      held.closesIn = row.id;

      if (held.callerLine === undefined && spoken.speaker === CALL_SPEAKER.CALLER) {
        held.callerLine = line;
      }

      if (held.firstAt === undefined && line.sentAt !== undefined) held.firstAt = line.sentAt;

      const lastAt = latest(held.lastAt, line.sentAt);
      const endMs = latest(held.endMs, spoken.toMs ?? spoken.fromMs);

      if (lastAt !== undefined) held.lastAt = lastAt;

      if (endMs !== undefined) held.endMs = endMs;
    }
  }

  return new Map(
    [...spans].map(([callId, held]) => [callId, spanOf(callId, held, standing.get(callId))]),
  );
}

export function opensTurn(message: AgentTranscriptMessage): boolean {
  if (message.role !== MESSAGE_ROLE.USER) return false;
  const spoken = spokenLineOf(message);

  return (
    spoken === undefined ||
    (isRecord(message.metadata) && Predicate.isString(message.metadata.delegation_id))
  );
}

export function delegatedTurnsOf(rows: readonly PlacedRow[]): ReadonlySet<string> {
  const delegated = new Set<string>();
  let openedOnCall = false;

  for (const { message } of rows) {
    if (isAgentTurn(message)) {
      if (openedOnCall) delegated.add(message.id);
      openedOnCall = false;
    } else if (opensTurn(message)) {
      openedOnCall = spokenLineOf(message) !== undefined;
    }
  }

  return delegated;
}

function callItemsOf(
  rows: readonly PlacedRow[],
  standing: readonly AgentStandingCall[] = [],
): readonly CallItem[] {
  const stands = new Map(standing.map((call) => [call.callId, call]));
  const lined = spansOf(rows, stands);
  const spans = [...lined.values()];

  const drawn = rows.flatMap(({ message }): CallItem[] => [
    ...spans.flatMap((span) =>
      span.opensIn === message.id ? [{ kind: CALL_ITEM.START, span }] : [],
    ),
    { kind: CALL_ITEM.ROW, message },
    ...spans.flatMap((span) =>
      span.closesIn === message.id && !stands.has(span.callId)
        ? [{ kind: CALL_ITEM.END, span }]
        : [],
    ),
  ]);

  const opening = standing.flatMap((call): CallItem[] =>
    lined.has(call.callId) ? [] : [{ kind: CALL_ITEM.START, span: openingSpan(call) }],
  );

  return [...drawn, ...opening];
}

export interface CallMarks {
  readonly opens: ReadonlyMap<string, readonly CallSpan[]>;
  readonly closes: ReadonlyMap<string, readonly CallSpan[]>;
  readonly opening: readonly CallSpan[];
}

export function callMarksOf(
  rows: readonly PlacedRow[],
  standing?: readonly AgentStandingCall[],
): CallMarks {
  const opens = new Map<string, CallSpan[]>();
  const closes = new Map<string, CallSpan[]>();
  const opening: CallSpan[] = [];

  for (const item of callItemsOf(rows, standing)) {
    if (item.kind === CALL_ITEM.ROW) continue;

    const marks = item.kind === CALL_ITEM.START ? opens : closes;
    const at = item.kind === CALL_ITEM.START ? item.span.opensIn : item.span.closesIn;

    if (at === undefined) opening.push(item.span);
    else marks.set(at, [...(marks.get(at) ?? []), item.span]);
  }

  return { opens, closes, opening };
}
