import {
  isRecord,
  isUuid,
  itemKind,
  LEGACY_APP_WORD,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
} from "@repo/wire";
import { Schema } from "effect";
import {
  AGENT_SENDER,
  type AgentSender,
  type AgentTranscriptMessage,
  MESSAGE_SENDER,
  PART_CUT_FIELD,
  type PartCut,
  storedObjectSchema,
} from "./agent-wire.js";
import { PRODUCT_NAME } from "./product-name.js";
import { countedNumber } from "./service-wire.js";
import { turnRecordOf } from "./turn-record.js";
import { withVia, writeViaRowFields } from "./write-via.js";

export const TRANSCRIPT_WINDOW = 100;

export const SENDER_NAME = {
  APP: PRODUCT_NAME,
  FORMER_MEMBER: "Former member",
} as const;

export const HELD_REPLY = { QUERY: "held", NONE: "none" } as const;

const HELD_REPLY_NAME = /^([^:]+):(\d{1,18}):\d{1,18}:[\d,]*$/;

export interface HeldReply {
  readonly messageId: string;
  readonly lowestOpen: string;
}

export function heldReplyOf(name: string): HeldReply | undefined {
  const [, messageId, lowestOpen] = HELD_REPLY_NAME.exec(name) ?? [];

  return messageId === undefined || lowestOpen === undefined || !isUuid(messageId)
    ? undefined
    : { messageId, lowestOpen };
}

const NullableString = Schema.NullOr(Schema.String);

const isPartCutField = Schema.is(Schema.Literals(Object.values(PART_CUT_FIELD)));
const NullableNumber = Schema.NullOr(countedNumber);

export const transcriptWindowRowSchema = Schema.Struct({
  id: Schema.String,
  seq: countedNumber,
  clientId: Schema.String,
  turnId: Schema.optionalKey(NullableString),
  role: itemKind(Schema.Literals(Object.values(MESSAGE_ROLE))),
  partCount: countedNumber,
  places: Schema.optionalKey(countedNumber),
  metadata: Schema.NullOr(storedObjectSchema),
  placedAt: countedNumber,
  finishedAt: NullableNumber,
  sender: NullableString,
  senderName: NullableString,
  senderModel: NullableString,
  memberId: NullableString,
  memberName: NullableString,
  agentId: NullableString,
  automationId: Schema.optionalKey(NullableString),
  agentTaskId: NullableString,
  journalId: NullableString,
  afterStep: NullableNumber,
  askTurnId: Schema.optionalKey(NullableString),
  askAfterStep: Schema.optionalKey(NullableNumber),
  turnStartedAt: NullableNumber,
  turnStatus: NullableString,
  turnModel: NullableString,
  turnEffort: NullableString,
  turnUsage: Schema.NullOr(Schema.Unknown),
  turnFailure: NullableString,
  turnFastRefused: Schema.NullOr(Schema.Boolean),
  turnSnapshotCommit: Schema.optionalKey(NullableString),
  turnFiles: Schema.optionalKey(Schema.NullOr(Schema.Unknown)),
  ...writeViaRowFields,
});

export type TranscriptWindowRow = typeof transcriptWindowRowSchema.Type;

export const transcriptWindowPartRowSchema = Schema.Struct({
  messageId: Schema.String,
  index: countedNumber,
  part: storedObjectSchema,
  cutField: NullableString,
  bytes: NullableNumber,
  head: NullableString,
  tail: NullableString,
});

export type TranscriptWindowPartRow = typeof transcriptWindowPartRowSchema.Type;

function senderOf(row: TranscriptWindowRow): AgentSender | undefined {
  switch (row.sender) {
    case MESSAGE_SENDER.MEMBER:
      return row.memberId === null || row.memberName === null
        ? { name: SENDER_NAME.FORMER_MEMBER, kind: AGENT_SENDER.FORMER }
        : withVia({ userId: row.memberId, name: row.memberName, kind: AGENT_SENDER.MEMBER }, row);
    case MESSAGE_SENDER.APP:
    case LEGACY_APP_WORD:
      return { name: SENDER_NAME.APP, kind: AGENT_SENDER.APP };
    case MESSAGE_SENDER.AUTOMATION: {
      const automationId = row.automationId ?? null;

      return row.senderName === null
        ? undefined
        : {
            name: row.senderName,
            kind: AGENT_SENDER.AUTOMATION,
            ...(automationId === null ? undefined : { automationId }),
          };
    }

    case MESSAGE_SENDER.GITHUB:
      return row.senderName === null
        ? undefined
        : { name: row.senderName, kind: AGENT_SENDER.GITHUB };
    case MESSAGE_SENDER.SLACK:
      return row.senderName === null
        ? undefined
        : { name: row.senderName, kind: AGENT_SENDER.SLACK };
    case MESSAGE_SENDER.AGENT:
      return row.senderName === null
        ? undefined
        : {
            name: row.senderName,
            agent: true,
            ...(row.senderModel === null ? undefined : { model: row.senderModel }),
            ...(row.agentId === null ? undefined : { agentId: row.agentId }),
          };
    default:
      return undefined;
  }
}

function spokenOnCall(row: TranscriptWindowRow): boolean {
  return (
    row.role !== MESSAGE_ROLE.SYSTEM &&
    isRecord(row.metadata) &&
    row.metadata.channel === MESSAGE_CHANNEL.VOICE
  );
}

function windowMessageOf(
  row: TranscriptWindowRow,
  partRows: readonly TranscriptWindowPartRow[],
): AgentTranscriptMessage {
  const ordered = partRows.toSorted((a, b) => a.index - b.index);

  const cutParts = ordered.flatMap((each): PartCut[] =>
    !isPartCutField(each.cutField) ||
    each.bytes === null ||
    each.head === null ||
    each.tail === null
      ? []
      : [
          {
            index: each.index,
            field: each.cutField,
            bytes: each.bytes,
            head: each.head,
            tail: each.tail,
          },
        ],
  );

  const message = {
    id: row.id,
    seq: row.seq,
    role: row.role,
    parts: ordered.map((each) => each.part),
    ...(row.metadata === null ? undefined : { metadata: row.metadata }),
    ...(cutParts.length === 0 ? undefined : { cutParts }),
  };

  if (row.role === MESSAGE_ROLE.USER) {
    const sentBy = senderOf(row);

    return {
      ...message,
      clientId: row.clientId,
      ...(sentBy === undefined ? undefined : { sentBy }),
      sentAt: row.placedAt,
      ...(row.journalId === null || row.afterStep === null
        ? undefined
        : { arrivedIn: { journalId: row.journalId, afterStep: row.afterStep } }),
    };
  }

  if (spokenOnCall(row)) return { ...message, sentAt: row.placedAt };

  if (row.turnStartedAt === null || row.turnStatus === null) return message;

  return {
    ...message,
    startedAt: row.turnStartedAt,
    ...(row.finishedAt === null ? undefined : { finishedAt: row.finishedAt }),
    ...turnRecordOf({
      status: row.turnStatus,
      model: row.turnModel,
      reasoningEffort: row.turnEffort,
      usage: row.turnUsage,
      failure: row.turnFailure,
      fastRefused: row.turnFastRefused === true,
      files: row.turnFiles,
    }),
  };
}

interface BuiltMessage {
  readonly parts: readonly TranscriptWindowPartRow[];
  readonly message: AgentTranscriptMessage;
}

function sameParts(
  built: readonly TranscriptWindowPartRow[],
  parts: readonly TranscriptWindowPartRow[],
): boolean {
  return built.length === parts.length && built.every((part, at) => part === parts[at]);
}

export type WindowMessages = (
  rows: readonly TranscriptWindowRow[],
  partRows: readonly TranscriptWindowPartRow[],
) => readonly AgentTranscriptMessage[];

export function keptWindowMessages(): WindowMessages {
  let built = new WeakMap<TranscriptWindowRow, BuiltMessage>();

  return (rows, partRows) => {
    const partsOf = new Map<string, TranscriptWindowPartRow[]>();

    for (const each of partRows) {
      const held = partsOf.get(each.messageId);

      if (held === undefined) partsOf.set(each.messageId, [each]);
      else held.push(each);
    }

    const next = new WeakMap<TranscriptWindowRow, BuiltMessage>();

    const messages = rows
      .toSorted((a, b) => a.seq - b.seq)
      .flatMap((row) => {
        const parts = partsOf.get(row.id) ?? [];

        if (parts.length !== row.partCount) return [];
        const was = built.get(row);

        const message =
          was !== undefined && sameParts(was.parts, parts)
            ? was.message
            : windowMessageOf(row, parts);

        next.set(row, { parts, message });

        return [message];
      });

    built = next;

    return messages;
  };
}

interface WindowRows {
  readonly window: readonly TranscriptWindowRow[];
  readonly windowParts: readonly TranscriptWindowPartRow[];
}

export function joinedWindowRows<Rows extends WindowRows>(held: Rows, past: Rows): Rows {
  const rowsAnswered = new Set(past.window.map((row) => row.id));
  const partsAnswered = new Set([...rowsAnswered, ...past.windowParts.map((row) => row.messageId)]);

  const window = [...held.window.filter((row) => !rowsAnswered.has(row.id)), ...past.window]
    .toSorted((a, b) => b.seq - a.seq)
    .slice(0, TRANSCRIPT_WINDOW);

  const kept = new Set(window.map((row) => row.id));

  const windowParts = [
    ...held.windowParts.filter((row) => !partsAnswered.has(row.messageId)),
    ...past.windowParts,
  ].filter((row) => kept.has(row.messageId));

  return { ...past, window, windowParts };
}

interface FollowedReply {
  readonly row: TranscriptWindowRow;
  readonly parts: readonly TranscriptWindowPartRow[];
  readonly snapshot: string;
}

function overlaid(
  reply: FollowedReply,
  row: TranscriptWindowRow,
  answered: readonly TranscriptWindowPartRow[],
): readonly TranscriptWindowPartRow[] {
  const stay = reply.parts.filter((part) => part.index < row.partCount);
  const parts = new Map([...stay, ...answered].map((part) => [part.index, part]));

  return [...parts.values()].toSorted((a, b) => a.index - b.index);
}

function wholeReply(
  { window, windowParts }: WindowRows,
  snapshot: string | undefined,
): FollowedReply | undefined {
  const row = window
    .filter((each) => each.role === MESSAGE_ROLE.ASSISTANT)
    .toSorted((a, b) => b.seq - a.seq)[0];

  if (row === undefined || snapshot === undefined) return undefined;
  const parts = windowParts.filter((part) => part.messageId === row.id);

  return parts.length === row.partCount && parts.length === row.places
    ? { row, parts, snapshot }
    : undefined;
}

export interface HeldReplies {
  readonly name: () => string;
  readonly completed: <Rows extends WindowRows>(
    rows: Rows,
    answer: { readonly past: boolean; readonly snapshot: string | undefined },
  ) => Rows;
}

export function heldReplies(): HeldReplies {
  let held: FollowedReply | undefined;

  return {
    name: () => (held === undefined ? HELD_REPLY.NONE : `${held.row.id}:${held.snapshot}`),
    completed: (rows, { past, snapshot }) => {
      const reply = past ? held : undefined;

      if (reply === undefined) {
        held = wholeReply(rows, snapshot);

        return rows;
      }

      const { id } = reply.row;
      const answered = rows.window.find((row) => row.id === id);
      const row = answered ?? reply.row;
      const others = rows.windowParts.filter((part) => part.messageId !== id);
      const own = rows.windowParts.filter((part) => part.messageId === id);
      const windowParts = [...others, ...overlaid(reply, row, own)];
      const window = answered === undefined ? [...rows.window, row] : rows.window;
      held = wholeReply({ window, windowParts }, snapshot);

      return { ...rows, windowParts };
    },
  };
}
