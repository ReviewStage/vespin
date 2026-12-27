import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { VOICE_SPEAKER, type VoiceSpeaker } from "@repo/features/agent-wire";
import { type AutomationFiring, FIRING_HANDS_OUTSIDE_WORDS } from "@repo/features/automation-wire";
import { DEVICE_AGENT_LINE_KIND } from "@repo/features/device-agent-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatAttachment } from "@repo/features/manager-chat-live";
import {
  RUN_EVENT,
  RUN_STATUS,
  RUN_TURN_ORIGIN,
  type RunEvent,
  type RunStatus,
  type RunTurnOrigin,
  STEP_START_PART,
  settledToolPart,
  TURN_FAILURE,
  type TurnFailure,
  toolPartType,
  UI_PART_STATE,
  UI_PART_TYPE,
} from "@repo/features/turn-run";
import { sessionKey } from "@repo/runtime/vocabulary";
import {
  type AppLineMetadata,
  type AutomationLineMetadata,
  type AwaitingLineMetadata,
  isWireString,
  jsonRoundTrip,
  MESSAGE_AUTHOR,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  type SchemaPath,
  type SchemaRefusal,
  type StoredMessageMetadata,
  TURN_ORIGIN,
  TURN_STATUS,
  TURN_TERMINAL,
  TURN_UNFINISHED,
  type TurnOrigin,
  type TurnStatus,
  type TurnTerminalStatus,
  type TypedAskMetadata,
  UNKNOWN_ACTION_STATUS,
} from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import {
  type CanonicalPartField,
  COMPACTED_PART,
  CONNECTION_LOST_PART,
  type ConnectionLostNotice,
  FOLDER_FALLBACK_PART,
  type FolderFallbackNotice,
  GOAL_PART,
  isSettledToolPartState,
  isStoredToolPart,
  readStoredUIMessages,
  SESSION_CLEARED_PART,
  type StoredToolPart,
  type StoredUIMessage,
  TOOL_PART_STATE,
  USAGE_LIMIT_PART,
} from "@repo/wire/ui-messages";
import { wellFormedSoFar } from "@repo/wire/well-formed";
import {
  asSchema,
  type ReasoningUIPart,
  type ToolSet,
  type ToolUIPart,
  type UIMessage,
  type UITools,
} from "ai";
import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  not,
  notExists,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  Cause,
  Context,
  Data,
  DateTime,
  Duration,
  Effect,
  Exit,
  Fiber,
  Metric,
  Option,
  Result,
  Schema,
} from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { findRowOption, type RowOf } from "../core/rows.js";
import { memberDb } from "../core/scoped-db.js";
import { CURRENT_TXID } from "../core/txid.js";
import { deviceAgentLine } from "../schemas/device-agent.js";
import { runnerLine } from "../schemas/runner-line.js";
import {
  conversations,
  messages,
  recordedSpokenLine,
  turnlessUserLine,
  turns,
} from "../schemas/storage.js";
import {
  CONVERSATION_KIND,
  type ConversationKind,
  MESSAGE_SENDER,
  messageSenderSchema,
} from "../storage-vocabulary.js";
import { expireTurnApprovals } from "./agent-approvals.js";
import { dataUrl, type HandedFile, lineParts, receivedPartsOf } from "./attached-file-parts.js";
import { EpochMillisColumnSchema, nullable } from "./columns.js";
import {
  DispatchClaimHeld,
  dispatchClaimStands,
  recordedWithinExpiry,
  releaseDispatchClaim,
  takeDispatchClaim,
  waitingOutDispatchClaim,
} from "./dispatch-claim.js";
import { transactionArmingDueChecks } from "./due-checks.js";
import { switchPendingSql } from "./handed-switch.js";
import type { LineSenderSchema } from "./line-sender.js";
import {
  deleteDroppedManagerChat,
  growManagerChatLine,
  MANAGER_CHAT_OUTCOME,
  type ManagerChatOutcome,
  writeManagerChatMessage,
} from "./manager-chat-messages.js";
import { COALESCED_LINE_SEPARATOR, noReceiptOfLine } from "./message-reads.js";
import { QUIET_TASK_SUBJECT, quietTaskChecksArmed } from "./task-stalls.js";
import { unstartedTurn } from "./turn-standing.js";
import {
  type AwaitedTurn,
  awaitedTurn,
  awaitTurn,
  carryTurn,
  dropAwaitingNothing,
  endTurn,
  holdQueuedTurns,
  holdQueuedTurnsForDevice,
  holdTurn,
  pausedTurnIds,
  pushQueuedPickup,
  queueTurn,
  releaseTurnFromDevice,
  requeueUntaken,
  startTurn,
  stopTurn,
  type TurnHold,
} from "./turn-state.js";

function unknownOutcome(reason: string) {
  return { status: UNKNOWN_ACTION_STATUS, reason } as const;
}

const UNKNOWN_OUTCOME_PROBE = unknownOutcome("the call was dispatched and its effect is unknown");

const toolsRefusingUnknownOutcome = (tools: ToolSet): Effect.Effect<readonly string[]> =>
  Effect.map(
    Effect.forEach(Object.entries(tools), ([name, declared]) => {
      if (declared.outputSchema === undefined) return Effect.succeed(undefined);
      const validate = asSchema(declared.outputSchema).validate;

      if (validate === undefined) return Effect.succeed(undefined);

      return Effect.map(
        Effect.promise(() => Promise.resolve(validate(UNKNOWN_OUTCOME_PROBE))),
        (result) => (result.success ? undefined : name),
      );
    }),
    (names) => names.filter((name) => name !== undefined),
  );

export type ConversationTarget = typeof ConversationTargetSchema.Type;

interface StoreWriterOptions {
  readonly tools: ToolSet;
}

export interface SettledAgentTurn {
  readonly userId: string;
  readonly conversationId: string;
  readonly turnId: string;
  readonly status: TurnStatus;
  readonly failure: string | null;
  readonly failureDetail: string | null;
  readonly ranMs: number;
  readonly switchPending?: boolean;
  readonly handOverRefused?: true;
}

export class SettledTurnListener extends Context.Service<
  SettledTurnListener,
  { readonly heard: (turn: SettledAgentTurn) => Effect.Effect<void, never, DatabaseServices> }
>()("SettledTurnListener") {}

export interface StartedAgentTurn {
  readonly userId: string;
  readonly conversationId: string;
  readonly turnId: string;
}

export class StartedTurnListener extends Context.Service<
  StartedTurnListener,
  { readonly heard: (turn: StartedAgentTurn) => Effect.Effect<void, never, DatabaseServices> }
>()("StartedTurnListener") {}

export const TURN_PAUSE = {
  PLAN_LIMIT: "plan_limit",
  USAGE_CAP: "usage_cap",
  DEVICE_OFFLINE: "device_offline",
} as const;

export type TurnPause = (typeof TURN_PAUSE)[keyof typeof TURN_PAUSE];

export interface PausedAgentTurn {
  readonly userId: string;
  readonly conversationId: string;
  readonly turnId: string;
  readonly reason: TurnPause;
}

export class PausedTurnListener extends Context.Service<
  PausedTurnListener,
  { readonly heard: (turn: PausedAgentTurn) => Effect.Effect<void, never, DatabaseServices> }
>()("PausedTurnListener") {}

export interface QueuedAgentTurn {
  readonly userId: string;
  readonly conversationId: string;
  readonly turnId: string;
}

export class QueuedTurnListener extends Context.Service<
  QueuedTurnListener,
  { readonly heard: (turn: QueuedAgentTurn) => Effect.Effect<void, never, DatabaseServices> }
>()("QueuedTurnListener") {}

export class HandOverListener extends Context.Service<
  HandOverListener,
  { readonly starting: (turn: QueuedAgentTurn) => Effect.Effect<void, never, DatabaseServices> }
>()("HandOverListener") {}

export const STORE_WRITE_EFFECT = {
  WRITTEN: "written",
  REPEATED: "repeated",
  IGNORED: "ignored",
} as const;

const WITHDRAWN_LINE_KEEP_MS = 25 * 60 * 60 * 1000;

type StoreWriteEffect = (typeof STORE_WRITE_EFFECT)[keyof typeof STORE_WRITE_EFFECT];

export const STORE_WRITE_REFUSAL = {
  NO_CONVERSATION: "no_conversation",
  NO_TURN: "no_turn",
  NO_CALL: "no_call",
  FINISHED: "finished",
  MESSAGE_REFUSED: "message_refused",
  BUSY: "busy",
  FENCED: "fenced",
  TAKEN: "taken",
  CHAT_REFUSED: "chat_refused",
} as const;

type StoreWriteRefusal = (typeof STORE_WRITE_REFUSAL)[keyof typeof STORE_WRITE_REFUSAL];

type Refused<Refusal extends StoreWriteRefusal> = { readonly refusal: Refusal };

type MessageRefused = Refused<typeof STORE_WRITE_REFUSAL.MESSAGE_REFUSED> & {
  readonly reason: SchemaRefusal;
  readonly path: SchemaPath;
};

type ChatRefused = Refused<typeof STORE_WRITE_REFUSAL.CHAT_REFUSED> & {
  readonly chat: Exclude<ManagerChatOutcome["status"], typeof MANAGER_CHAT_OUTCOME.DONE>;
};

class ChatMessageRefused extends Data.TaggedError("ChatMessageRefused")<{
  readonly chat: ChatRefused["chat"];
}> {}

const NO_CONVERSATION: Refused<typeof STORE_WRITE_REFUSAL.NO_CONVERSATION> = {
  refusal: STORE_WRITE_REFUSAL.NO_CONVERSATION,
};

const NO_TURN: Refused<typeof STORE_WRITE_REFUSAL.NO_TURN> = {
  refusal: STORE_WRITE_REFUSAL.NO_TURN,
};

const LINE_KEY_TAKEN: Refused<typeof STORE_WRITE_REFUSAL.TAKEN> = {
  refusal: STORE_WRITE_REFUSAL.TAKEN,
};

const CONVERSATION_BUSY: Refused<typeof STORE_WRITE_REFUSAL.BUSY> = {
  refusal: STORE_WRITE_REFUSAL.BUSY,
};

export type StoreWriteResult = Result.Result<
  StoreWriteEffect,
  | Refused<
      | typeof STORE_WRITE_REFUSAL.NO_CONVERSATION
      | typeof STORE_WRITE_REFUSAL.NO_TURN
      | typeof STORE_WRITE_REFUSAL.NO_CALL
      | typeof STORE_WRITE_REFUSAL.FINISHED
      | typeof STORE_WRITE_REFUSAL.FENCED
    >
  | MessageRefused
>;

interface TurnEnqueue {
  readonly turnId?: string;
  readonly runtimeTurnId?: string;
  readonly origin: TurnOrigin;
  readonly model?: string;
  readonly reasoningEffort?: string;
  readonly promptHash?: string;
  readonly toolSetHash?: string;
}

interface TurnCancelRequest {
  readonly turnId: string;
  readonly at: Date;
  readonly key?: string;
  readonly by?: string;
}

type TurnCancelResult = Result.Result<StoreWriteEffect, typeof NO_CONVERSATION | typeof NO_TURN>;

type TurnEnqueueResult = Result.Result<
  { readonly turnId: string; readonly effect: StoreWriteEffect },
  typeof NO_CONVERSATION
>;

export type LineSender = typeof LineSenderSchema.Type;

export function senderNameOf(sender: LineSender | undefined): string | null {
  switch (sender?.kind) {
    case MESSAGE_SENDER.AUTOMATION:
    case MESSAGE_SENDER.AGENT:
    case MESSAGE_SENDER.SLACK:
      return sender.name;
    case MESSAGE_SENDER.GITHUB:
      return sender.login;
    default:
      return null;
  }
}

interface AwaitingLineWrite {
  readonly text: string;
  readonly clientKey: string;
  readonly attachments?: readonly HandedFile[] | undefined;
  readonly mentioned?: string | undefined;
  readonly sender: LineSender;
  readonly metadata?: AwaitingLineMetadata | undefined;
  readonly adopts?: readonly string[] | undefined;
  readonly chat?: AwaitingChatMessage | undefined;
}

interface AwaitingChatMessage {
  readonly agentId: string;
  readonly userId: string;
  readonly authorUserId: string | null;
  readonly authorName: string;
  readonly id: string;
  readonly inReplyTo: string | null;
  readonly text?: string | undefined;
  readonly inboxMessageId?: string | undefined;
}

interface VoiceLineWrite {
  readonly key: string;
  readonly callId: string;
  readonly speaker: VoiceSpeaker;
  readonly text: string;
  readonly sender: LineSender;
  readonly fromMs?: number | undefined;
  readonly toMs?: number | undefined;
  readonly eventId?: string | undefined;
}

type VoiceLineWritten = Result.Result<
  { readonly effect: StoreWriteEffect; readonly txid?: string },
  typeof NO_CONVERSATION | MessageRefused | typeof LINE_KEY_TAKEN
>;

const TYPED_LINE_METADATA: TypedAskMetadata = {
  channel: MESSAGE_CHANNEL.TYPED,
};

export const APP_LINE_METADATA: AppLineMetadata = { channel: MESSAGE_CHANNEL.APP };

export const APP_LINE = {
  sender: { kind: MESSAGE_SENDER.APP },
  metadata: APP_LINE_METADATA,
  serverWords: "",
  mentionWords: "",
} as const;

export function automationLineMetadata(
  firing: AutomationFiring,
  origins: readonly string[] = [],
): AutomationLineMetadata {
  return {
    channel: MESSAGE_CHANNEL.AUTOMATION,
    outside_words: FIRING_HANDS_OUTSIDE_WORDS[firing.kind],
    ...(origins.length === 0 ? undefined : { origins }),
  };
}

type AwaitingLineWritten = Result.Result<
  Option.Option<{
    readonly id: string;
    readonly effect: StoreWriteEffect;
    readonly txid?: string;
  }>,
  typeof NO_CONVERSATION | typeof CONVERSATION_BUSY | MessageRefused | ChatRefused
>;

export type LostLine = typeof LostLineSchema.Type;

type LostLinesResent = Result.Result<
  { readonly taken: readonly string[]; readonly stopped: boolean },
  typeof NO_CONVERSATION | typeof CONVERSATION_BUSY
>;

type AwaitingLineTake =
  | { readonly text: string; readonly turnId: string }
  | { readonly clientId: string; readonly turnId: string };

const AWAITING_LINE_DISPATCH_DEADLINE = Duration.seconds(30);

export interface LineRefused {
  readonly refused: { readonly failure: TurnFailure; readonly failureDetail: string };
  readonly unwatched?: true;
}

export const LINE_WAITS_ON_DEVICE = "waits-on-device";

export const LINE_GATHERS = "gathers";

export type LineDispatched =
  | boolean
  | LineRefused
  | typeof LINE_WAITS_ON_DEVICE
  | typeof LINE_GATHERS;

type LineResent = boolean | typeof LINE_WAITS_ON_DEVICE;

type AwaitingLineTaken = Result.Result<readonly string[], typeof NO_CONVERSATION | typeof NO_TURN>;

interface TurnNoteWrite {
  readonly clientKey: string;
  readonly text: string;
  readonly sender: LineSender;
  readonly metadata: AwaitingLineMetadata;
  readonly turnId: string;
}

export const NOTE_STANDING = {
  WRITTEN: "written",
  REACHED: "reached",
  UNREACHED: "unreached",
} as const;

type NoteStanding = (typeof NOTE_STANDING)[keyof typeof NOTE_STANDING];

type TurnNoted = Result.Result<
  NoteStanding,
  typeof NO_CONVERSATION | typeof NO_TURN | MessageRefused
>;

export interface StoreWriter {
  consume(target: ConversationTarget, event: RunEvent): Write<StoreWriteResult>;
  consumeAll(
    target: ConversationTarget,
    events: readonly RunEvent[],
  ): Write<readonly StoreWriteResult[]>;
  enqueueTurn(target: ConversationTarget, enqueue: TurnEnqueue): Write<TurnEnqueueResult>;
  requestTurnCancel(target: ConversationTarget, cancel: TurnCancelRequest): Write<TurnCancelResult>;
  writeAwaitingLine(
    target: ConversationTarget,
    line: AwaitingLineWrite,
    dispatch: Effect.Effect<LineDispatched>,
  ): Write<AwaitingLineWritten>;
  takeAwaitingLine(target: ConversationTarget, take: AwaitingLineTake): Write<AwaitingLineTaken>;
  noteTurn(target: ConversationTarget, note: TurnNoteWrite): Write<TurnNoted>;
  recordVoiceLine(target: ConversationTarget, line: VoiceLineWrite): Write<VoiceLineWritten>;
  resendLostLines(
    target: ConversationTarget,
    dispatch: (line: LostLine) => Effect.Effect<LineResent>,
    cutOff?: string,
  ): Write<LostLinesResent>;
  requeueLine(
    target: ConversationTarget,
    lineId: string,
  ): Write<Result.Result<boolean, typeof NO_CONVERSATION>>;
  carryTurn(
    target: ConversationTarget,
    carry: { readonly turnId: string; readonly attempt: number },
  ): Write<Result.Result<boolean, typeof NO_CONVERSATION>>;
  holdTurn(
    target: ConversationTarget,
    hold: TurnHold,
  ): Write<Result.Result<boolean, typeof NO_CONVERSATION>>;
  holdQueuedTurns(
    target: ConversationTarget,
    until: Date,
    pickupWithinMs: number,
    onCap?: boolean,
  ): Write<Result.Result<readonly string[], typeof NO_CONVERSATION>>;
  holdQueuedTurnsForDevice(
    target: ConversationTarget,
  ): Write<Result.Result<readonly string[], typeof NO_CONVERSATION>>;
  releaseTurnFromDevice(
    target: ConversationTarget,
    turnId: string,
  ): Write<Result.Result<boolean, typeof NO_CONVERSATION>>;
  pushQueuedPickup(
    target: ConversationTarget,
    withinMs: number,
  ): Write<Result.Result<void, typeof NO_CONVERSATION>>;
  markSessionCleared(
    target: ConversationTarget,
  ): Write<Result.Result<void, typeof NO_CONVERSATION>>;
  markFolderFallback(
    target: ConversationTarget,
    notice: FolderFallbackNotice,
  ): Write<Result.Result<void, typeof NO_CONVERSATION>>;
}

const TURN_ORIGIN_OF_RUN_ORIGIN = {
  [RUN_TURN_ORIGIN.TYPED]: TURN_ORIGIN.TYPED,
  [RUN_TURN_ORIGIN.SPOKEN]: TURN_ORIGIN.SPOKEN,
  [RUN_TURN_ORIGIN.CHILD]: TURN_ORIGIN.CHILD,
} as const satisfies Record<RunTurnOrigin, TurnOrigin>;

function turnStatusOf(status: RunStatus): TurnTerminalStatus {
  switch (status) {
    case RUN_STATUS.SUCCEEDED:
      return TURN_STATUS.SETTLED;
    case RUN_STATUS.CANCELED:
      return TURN_STATUS.CANCELED;
    case RUN_STATUS.FAILED:
    case RUN_STATUS.TIMED_OUT:
    case RUN_STATUS.INTERRUPTED:
    case RUN_STATUS.QUEUED:
    case RUN_STATUS.RUNNING:
      return TURN_STATUS.FAILED;
  }
}

const TURN_FAILURE_DETAIL = { CHARS: 2000 } as const;

const TERMINAL_TURN_STATUSES: ReadonlySet<TurnStatus> = new Set(TURN_TERMINAL);

type ToolPart = ToolUIPart<UITools>;

type Parts = StoredUIMessage["parts"];

const MODEL_AUTHORED = { author: MESSAGE_AUTHOR.MODEL } as const;

function required<A>(row: Option.Option<A>, absent: string): Effect.Effect<A> {
  return Option.match(row, { onNone: () => Effect.die(new Error(absent)), onSome: Effect.succeed });
}

const readsJsonObject = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

const readsPartTypes = Schema.is(Schema.Array(Schema.Struct({ type: Schema.String })));

const StoredPartsColumnSchema: Schema.Codec<Parts> = Schema.declare((input): input is Parts =>
  readsPartTypes(input),
);

const MessageMetadataColumnSchema: Schema.Codec<StoredMessageMetadata> = Schema.declare(
  (input): input is StoredMessageMetadata => readsJsonObject(input),
);

const MessageRoleSchema = Schema.Literals(Object.values(MESSAGE_ROLE));

const TurnStatusSchema = Schema.Literals(Object.values(TURN_STATUS));

const RowIdSchema = Schema.Struct({ id: Schema.String });

const ConversationTargetSchema = Schema.Struct({
  userId: Schema.String,
  conversationId: Schema.String,
});

const SequenceSchema = Schema.Struct({ next: EpochMillisColumnSchema });

const MESSAGE_ROW_DECODERS = {
  parts: StoredPartsColumnSchema,
  metadata: Schema.NullOr(MessageMetadataColumnSchema),
};

type MessageRow = RowOf<typeof findMessageByClientId>;

const MessageInsertSchema = Schema.Struct({
  userId: Schema.String,
  conversationId: Schema.String,
  seq: Schema.Int,
  turnId: Schema.NullOr(Schema.String),
  clientId: Schema.String,
  role: MessageRoleSchema,
  parts: StoredPartsColumnSchema,
  metadata: Schema.NullOr(MessageMetadataColumnSchema),
  createdAt: Schema.Date,
  placedAt: Schema.Date,
  finishedAt: Schema.NullOr(Schema.Date),
  sender: Schema.NullOr(messageSenderSchema),
  senderUserId: Schema.NullOr(Schema.String),
  senderName: Schema.NullOr(Schema.String),
  senderModel: Schema.NullOr(Schema.String),
  senderAgentId: Schema.NullOr(Schema.String),
  senderAutomationId: Schema.NullOr(Schema.String),
  viaClientId: Schema.NullOr(Schema.String),
  awaitsTurnId: Schema.NullOr(Schema.String),
});

const lockConversation = SqlSchema.findOneOption({
  Request: ConversationTargetSchema,
  Result: Schema.Struct({
    id: Schema.String,
    kind: Schema.Literals(Object.values(CONVERSATION_KIND)),
    switchPending: Schema.Boolean,
  }),
  execute: (target) =>
    Database.use((db) =>
      db
        .select({ id: conversations.id, kind: conversations.kind, switchPending: switchPendingSql })
        .from(conversations)
        .where(
          and(eq(conversations.id, target.conversationId), eq(conversations.userId, target.userId)),
        )
        .for("update"),
    ),
});

const pastTheHighestMessageSeq = (conversationId: string) =>
  queryBuilder
    .select({ free: sql<number>`coalesce(max(${messages.seq}), 0) + 1` })
    .from(messages)
    .where(eq(messages.conversationId, conversationId));

const allocateMessageSequence = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, now: Schema.Date }),
  Result: SequenceSchema,
  execute: (request) =>
    Database.use((db) =>
      db
        .update(conversations)
        .set({
          nextMessageSeq: sql`greatest(${conversations.nextMessageSeq}, ${pastTheHighestMessageSeq(request.conversationId)}) + 1`,
          lastActivityAt: request.now,
        })
        .where(eq(conversations.id, request.conversationId))
        .returning({ next: conversations.nextMessageSeq }),
    ),
});

const findTurn = findRowOption({
  Request: Schema.Struct({ turnId: Schema.String, conversationId: Schema.String }),
  execute: (request) =>
    Database.use((db) =>
      db
        .select({
          status: turns.status,
          queuedAt: turns.queuedAt,
          startedAt: turns.startedAt,
          cancelRequestedAt: turns.cancelRequestedAt,
        })
        .from(turns)
        .where(and(eq(turns.id, request.turnId), eq(turns.conversationId, request.conversationId))),
    ),
});

const findMessageByClientId = findRowOption({
  Request: Schema.Struct({ conversationId: Schema.String, clientId: Schema.String }),
  decode: MESSAGE_ROW_DECODERS,
  execute: (request) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          parts: messages.parts,
          metadata: messages.metadata,
          finishedAt: messages.finishedAt,
        })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, request.conversationId),
            eq(messages.clientId, request.clientId),
          ),
        ),
    ),
});

const findNoteTurnStart = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, clientId: Schema.String }),
  Result: Schema.Struct({
    turnId: Schema.NullOr(Schema.String),
    startedAt: Schema.NullOr(Schema.Date),
    status: Schema.NullOr(TurnStatusSchema),
  }),
  execute: (request) =>
    Database.use((db) =>
      db
        .select({ turnId: messages.turnId, startedAt: turns.startedAt, status: turns.status })
        .from(messages)
        .leftJoin(turns, eq(turns.id, messages.turnId))
        .where(
          and(
            eq(messages.conversationId, request.conversationId),
            eq(messages.clientId, request.clientId),
          ),
        ),
    ),
});

const insertMessageRow = findRowOption({
  Request: MessageInsertSchema,
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(messages)
        .values({
          userId: row.userId,
          conversationId: row.conversationId,
          seq: row.seq,
          turnId: row.turnId,
          clientId: row.clientId,
          role: row.role,
          parts: row.parts,
          metadata: row.metadata,
          createdAt: row.createdAt,
          placedAt: row.placedAt,
          finishedAt: row.finishedAt,
          sender: row.sender,
          senderUserId: row.senderUserId,
          senderName: row.senderName,
          senderModel: row.senderModel,
          senderAgentId: row.senderAgentId,
          senderAutomationId: row.senderAutomationId,
          viaClientId: row.viaClientId,
          awaitsTurnId: row.awaitsTurnId,
        })
        .returning({ id: messages.id, txid: CURRENT_TXID }),
    ),
});

const BUMPED_REVISION = "bumped";

const bumpedRevision = (conversationId: string) =>
  queryBuilder.$with(BUMPED_REVISION, { journalRevision: conversations.journalRevision }).as(
    sql`update ${conversations}
        set ${sql.identifier(conversations.journalRevision.name)} = ${conversations.journalRevision} + 1
        where ${eq(conversations.id, conversationId)}
        returning ${conversations.journalRevision}`,
  );

const landedRevision = (bumped: ReturnType<typeof bumpedRevision>) =>
  sql<number>`(select ${bumped.journalRevision} from ${bumped})`;

const updateMessageParts = SqlSchema.void({
  Request: Schema.Struct({
    id: Schema.String,
    conversationId: Schema.String,
    parts: StoredPartsColumnSchema,
  }),
  execute: (row) => {
    const bumped = bumpedRevision(row.conversationId);

    return Database.use((db) =>
      db
        .with(bumped)
        .update(messages)
        .set({ parts: row.parts, revision: landedRevision(bumped) })
        .where(eq(messages.id, row.id)),
    );
  },
});

const updateMessageActivity = SqlSchema.void({
  Request: Schema.Struct({
    id: Schema.String,
    conversationId: Schema.String,
    activity: Schema.NullOr(Schema.String),
  }),
  execute: (row) => {
    const bumped = bumpedRevision(row.conversationId);

    return Database.use((db) =>
      db
        .with(bumped)
        .update(messages)
        .set({ activity: row.activity, revision: landedRevision(bumped) })
        .where(eq(messages.id, row.id)),
    );
  },
});

const finishMessage = SqlSchema.void({
  Request: Schema.Struct({
    id: Schema.String,
    conversationId: Schema.String,
    parts: StoredPartsColumnSchema,
    finishedAt: Schema.Date,
  }),
  execute: (row) => {
    const bumped = bumpedRevision(row.conversationId);

    return Database.use((db) =>
      db
        .with(bumped)
        .update(messages)
        .set({
          parts: row.parts,
          activity: null,
          finishedAt: row.finishedAt,
          revision: landedRevision(bumped),
        })
        .where(eq(messages.id, row.id)),
    );
  },
});

const completeMessage = SqlSchema.void({
  Request: Schema.Struct({
    id: Schema.String,
    conversationId: Schema.String,
    parts: StoredPartsColumnSchema,
    metadata: Schema.NullOr(MessageMetadataColumnSchema),
    finishedAt: Schema.Date,
  }),
  execute: (row) => {
    const bumped = bumpedRevision(row.conversationId);

    return Database.use((db) =>
      db
        .with(bumped)
        .update(messages)
        .set({
          parts: row.parts,
          metadata: row.metadata,
          activity: null,
          finishedAt: row.finishedAt,
          revision: landedRevision(bumped),
        })
        .where(eq(messages.id, row.id)),
    );
  },
});

const findCallLine = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, clientId: Schema.String }),
  Result: Schema.Struct({
    id: Schema.String,
    role: MessageRoleSchema,
    parts: StoredPartsColumnSchema,
    metadata: Schema.NullOr(MessageMetadataColumnSchema),
  }),
  execute: (request) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          role: messages.role,
          parts: messages.parts,
          metadata: messages.metadata,
        })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, request.conversationId),
            eq(messages.clientId, request.clientId),
          ),
        ),
    ),
});

const findRecordedCallerLines = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, clientIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({
    id: Schema.String,
    clientId: Schema.String,
    metadata: Schema.NullOr(MessageMetadataColumnSchema),
  }),
  execute: (request) =>
    Database.use((db) =>
      db
        .select({ id: messages.id, clientId: messages.clientId, metadata: messages.metadata })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, request.conversationId),
            inArray(messages.clientId, [...request.clientIds]),
            eq(messages.role, MESSAGE_ROLE.USER),
            isNull(messages.withdrawnAt),
            recordedSpokenLine(messages),
          ),
        )
        .orderBy(asc(messages.seq)),
    ),
});

const adoptCallerLine = SqlSchema.findOneOption({
  Request: Schema.Struct({
    id: Schema.String,
    conversationId: Schema.String,
    metadata: MessageMetadataColumnSchema,
    awaitsTurnId: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({ txid: Schema.String }),
  execute: (row) => {
    const bumped = bumpedRevision(row.conversationId);

    return Database.use((db) =>
      db
        .with(bumped)
        .update(messages)
        .set({
          metadata: row.metadata,
          awaitsTurnId: row.awaitsTurnId,
          revision: landedRevision(bumped),
        })
        .where(eq(messages.id, row.id))
        .returning({ txid: CURRENT_TXID }),
    );
  },
});

const releaseCallerLines = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String, ids: Schema.Array(Schema.String) }),
  execute: (request) => {
    const bumped = bumpedRevision(request.conversationId);

    return Database.use((db) =>
      db
        .with(bumped)
        .update(messages)
        .set({
          metadata: sql`${messages.metadata} - 'delegation_id'`,
          awaitsTurnId: null,
          revision: landedRevision(bumped),
        })
        .where(
          and(
            eq(messages.conversationId, request.conversationId),
            inArray(messages.id, [...request.ids]),
            isNull(messages.turnId),
          ),
        ),
    );
  },
});

const reviseJournal = SqlSchema.void({
  Request: Schema.Struct({ id: Schema.String, conversationId: Schema.String }),
  execute: (row) => {
    const bumped = bumpedRevision(row.conversationId);

    return Database.use((db) =>
      db
        .with(bumped)
        .update(messages)
        .set({ revision: landedRevision(bumped) })
        .where(eq(messages.id, row.id)),
    );
  },
});

function pendingToolPart(
  event: Extract<RunEvent, { kind: typeof RUN_EVENT.TOOL_CALL_STARTED }>,
): ToolPart & CanonicalPartField {
  const { name, callId, input, canonical } = event;

  return {
    type: toolPartType(name),
    toolCallId: callId,
    state: TOOL_PART_STATE.INPUT_AVAILABLE,
    input,
    ...(canonical === undefined ? undefined : { canonical }),
  };
}

const UNANSWERED_REASON = {
  ENDED: "The turn ended before the call answered; it may have run.",
  CANCELED: "The turn was canceled before the call answered; it may have run.",
  RETRIED:
    "The step that asked for the call was run again before the call answered; it may have run.",
} as const;

type UnansweredReason = (typeof UNANSWERED_REASON)[keyof typeof UNANSWERED_REASON];

function unansweredToolPart(
  part: StoredToolPart & CanonicalPartField,
  reason: UnansweredReason,
): ToolPart & CanonicalPartField {
  const { canonical } = part;

  return {
    type: part.type,
    toolCallId: part.toolCallId,
    state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
    input: part.input,
    output: unknownOutcome(reason),
    ...(canonical === undefined ? undefined : { canonical }),
  };
}

function reasoningPart(summary: string, id: string): ReasoningUIPart {
  return { type: UI_PART_TYPE.REASONING, id, text: summary, state: UI_PART_STATE.DONE };
}

function toolPartOf(
  parts: Parts,
  callId: string,
): { index: number; part: StoredToolPart } | undefined {
  const index = parts.findIndex((part) => isStoredToolPart(part) && part.toolCallId === callId);
  const part = parts[index];

  return part !== undefined && isStoredToolPart(part) ? { index, part } : undefined;
}

interface HeldJournal {
  readonly row: MessageRow;
  readonly dirty: boolean;
}

interface WriterContext {
  readonly tools: ToolSet;
  readonly now: Date;
  readonly target: ConversationTarget;
  readonly kind: ConversationKind;
  readonly switchPending: boolean;
  readonly journals: Map<string, HeldJournal>;
  readonly settled: SettledAgentTurn[];
  readonly queued: QueuedAgentTurn[];
  readonly started: StartedAgentTurn[];
  readonly paused: PausedAgentTurn[];
}

type AfterCommit = Pick<WriterContext, "settled" | "queued" | "started" | "paused">;

type Write<Result> = Effect.Effect<Result, StoreFailure, DatabaseServices>;

type Admitted = Result.Result<StoredUIMessage, MessageRefused>;

function admitted(
  context: WriterContext,
  message: UIMessage | StoredUIMessage,
): Effect.Effect<Admitted> {
  return Effect.flatMap(
    readStoredUIMessages(jsonRoundTrip([message]), context.tools),
    (read): Effect.Effect<Admitted> => {
      if (!read.ok) {
        return Effect.succeed(
          Result.fail({
            refusal: STORE_WRITE_REFUSAL.MESSAGE_REFUSED,
            reason: read.refusal,
            path: read.path,
          }),
        );
      }

      const [stored] = read.value;

      return stored === undefined
        ? Effect.die(new Error("the reader answered no row for one message"))
        : Effect.succeed(Result.succeed(stored));
    },
  );
}

const allocateMessageSeq = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
): Effect.fn.Return<number, StoreFailure, DatabaseServices> {
  const row = yield* allocateMessageSequence({
    conversationId: context.target.conversationId,
    now: context.now,
  });

  const allocated = yield* required(row, "the conversation vanished under its own lock");

  return allocated.next - 1;
});

function turnRow(
  context: WriterContext,
  turnId: string,
): Write<Option.Option<RowOf<typeof findTurn>>> {
  return findTurn({ turnId, conversationId: context.target.conversationId });
}

function messageByClientId(
  context: WriterContext,
  clientId: string,
): Write<Option.Option<MessageRow>> {
  return findMessageByClientId({
    conversationId: context.target.conversationId,
    clientId,
  });
}

function journalRow(context: WriterContext, turnId: string): Write<Option.Option<MessageRow>> {
  const held = context.journals.get(turnId);

  if (held !== undefined) return Effect.succeed(Option.some(held.row));

  return Effect.tap(messageByClientId(context, turnId), (read) =>
    Effect.sync(() => {
      if (Option.isSome(read)) context.journals.set(turnId, { row: read.value, dirty: false });
    }),
  );
}

function holdJournal(context: WriterContext, turnId: string, row: MessageRow, dirty: boolean) {
  context.journals.set(turnId, { row, dirty });
}

const TRANSCRIPT_KINDS: ReadonlySet<string> = new Set([
  CONVERSATION_KIND.AGENT,
  CONVERSATION_KIND.CHILD,
]);

const JOURNAL_METRIC = {
  REWRITE_BYTES: Metric.histogram("app.transcript.journal_rewrite_bytes", {
    description: "Bytes of parts a landed journal amendment wrote, as the row's whole parts",
    boundaries: Metric.exponentialBoundaries({ start: 1024, factor: 2, count: 12 }),
  }),
} as const;

function landJournals(context: WriterContext): Write<void> {
  return Effect.forEach(
    [...context.journals.entries()],
    ([turnId, held]) =>
      held.dirty
        ? Effect.andThen(
            updateMessageParts({
              id: held.row.id,
              conversationId: context.target.conversationId,
              parts: held.row.parts,
            }),
            Effect.andThen(
              TRANSCRIPT_KINDS.has(context.kind)
                ? Metric.update(
                    JOURNAL_METRIC.REWRITE_BYTES,
                    Buffer.byteLength(JSON.stringify(held.row.parts)),
                  )
                : Effect.void,
              Effect.sync(() => holdJournal(context, turnId, held.row, false)),
            ),
          )
        : Effect.void,
    { discard: true },
  );
}

interface InsertedMessage {
  readonly id: string;
  readonly seq: number;
  readonly txid: string;
}

const insertMessage = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  row: {
    clientId: string;
    turnId: string | undefined;
    message: StoredUIMessage;
    finishedAt: Date | undefined;
    sender?: LineSender;
    awaitsTurnId?: string | undefined;
  },
): Effect.fn.Return<InsertedMessage, StoreFailure, DatabaseServices> {
  const seq = yield* allocateMessageSeq(context);

  const metadata: StoredMessageMetadata | undefined =
    row.message.role === MESSAGE_ROLE.SYSTEM ? undefined : row.message.metadata;

  const createdAt = context.now;

  const inserted = yield* insertMessageRow({
    userId: context.target.userId,
    conversationId: context.target.conversationId,
    seq,
    turnId: nullable(row.turnId),
    clientId: row.clientId,
    role: row.message.role,
    parts: row.message.parts,
    metadata: nullable(metadata),
    createdAt,
    placedAt: createdAt,
    finishedAt: nullable(row.finishedAt),
    sender: nullable(row.sender?.kind),
    senderUserId: row.sender?.kind === MESSAGE_SENDER.MEMBER ? row.sender.userId : null,
    senderName: senderNameOf(row.sender),
    senderModel: row.sender?.kind === MESSAGE_SENDER.AGENT ? row.sender.model : null,
    senderAgentId: row.sender?.kind === MESSAGE_SENDER.AGENT ? row.sender.agentId : null,
    senderAutomationId:
      row.sender?.kind === MESSAGE_SENDER.AUTOMATION ? nullable(row.sender.automationId) : null,
    viaClientId:
      row.sender?.kind === MESSAGE_SENDER.MEMBER ? nullable(row.sender.viaClientId) : null,
    awaitsTurnId: nullable(row.awaitsTurnId),
  });

  const written = yield* required(inserted, "the message insert answered no row");

  return { id: written.id, seq, txid: written.txid };
});

type Journal = Result.Result<
  MessageRow,
  Refused<typeof STORE_WRITE_REFUSAL.NO_TURN | typeof STORE_WRITE_REFUSAL.FINISHED>
>;

function openTurn(
  context: WriterContext,
  turnId: string,
): Write<
  Option.Option<Refused<typeof STORE_WRITE_REFUSAL.NO_TURN | typeof STORE_WRITE_REFUSAL.FINISHED>>
> {
  return Effect.map(turnRow(context, turnId), (turn) => {
    if (Option.isNone(turn)) return Option.some(NO_TURN);

    if (TERMINAL_TURN_STATUSES.has(turn.value.status)) {
      return Option.some({ refusal: STORE_WRITE_REFUSAL.FINISHED } as const);
    }

    return Option.none();
  });
}

const journal = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  turnId: string,
): Effect.fn.Return<Journal, StoreFailure, DatabaseServices> {
  const standing = yield* journalRow(context, turnId);

  if (Option.isSome(standing)) return Result.succeed(standing.value);
  const closed = yield* openTurn(context, turnId);

  if (Option.isSome(closed)) return Result.fail(closed.value);

  const { id } = yield* insertMessage(context, {
    clientId: turnId,
    turnId,
    message: { id: turnId, role: MESSAGE_ROLE.ASSISTANT, metadata: MODEL_AUTHORED, parts: [] },
    finishedAt: undefined,
  });

  const opened: MessageRow = { id, parts: [], metadata: MODEL_AUTHORED, finishedAt: null };
  holdJournal(context, turnId, opened, false);

  return Result.succeed(opened);
});

const amendJournal = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  turnId: string,
  row: MessageRow,
  parts: Parts,
): Effect.fn.Return<StoreWriteResult, StoreFailure, DatabaseServices> {
  const read = yield* admitted(context, {
    id: row.id,
    role: MESSAGE_ROLE.ASSISTANT,
    metadata: MODEL_AUTHORED,
    parts,
  });

  if (Result.isFailure(read)) return Result.fail(read.failure);
  holdJournal(context, turnId, { ...row, parts: read.success.parts }, true);

  return Result.succeed(STORE_WRITE_EFFECT.WRITTEN);
});

const turnStarted = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  event: Extract<RunEvent, { kind: typeof RUN_EVENT.TURN_STARTED }>,
): Effect.fn.Return<StoreWriteResult, StoreFailure, DatabaseServices> {
  const started = yield* startTurn(
    context.target,
    {
      turnId: event.turnId,
      origin: TURN_ORIGIN_OF_RUN_ORIGIN[event.origin],
      attempt: event.attempt ?? 0,
      at: new Date(event.at),
    },
    yield* turnRow(context, event.turnId),
  );

  if (started && context.kind === CONVERSATION_KIND.AGENT) {
    context.started.push({ ...context.target, turnId: event.turnId });
  }

  return Result.succeed(started ? STORE_WRITE_EFFECT.WRITTEN : STORE_WRITE_EFFECT.REPEATED);
});

const turnEnded = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  event: Extract<RunEvent, { kind: typeof RUN_EVENT.TURN_ENDED }>,
): Effect.fn.Return<StoreWriteResult, StoreFailure, DatabaseServices> {
  const standing = yield* turnRow(context, event.turnId);

  if (Option.isNone(standing)) return Result.fail({ refusal: STORE_WRITE_REFUSAL.NO_TURN });

  if (TERMINAL_TURN_STATUSES.has(standing.value.status)) {
    return Result.succeed(STORE_WRITE_EFFECT.REPEATED);
  }

  const settledAt = new Date(event.at);
  const status = turnStatusOf(event.status);
  const failure = event.failure ?? (status === TURN_STATUS.FAILED ? event.status : undefined);
  const failureDetail = event.failureDetail?.slice(0, TURN_FAILURE_DETAIL.CHARS);

  const ended = yield* endTurn(context.target, {
    turnId: event.turnId,
    attempt: event.attempt ?? 0,
    lapsedAt: event.lapsedAt === undefined ? null : new Date(event.lapsedAt),
    status,
    settledAt,
    failure: nullable(failure),
    failureDetail: nullable(failureDetail),
    usage: nullable(
      event.usage === undefined
        ? undefined
        : {
            ...event.usage,
            ...(event.usageByModel === undefined ? undefined : { byModel: event.usageByModel }),
          },
    ),
    responseIds: event.responseIds,
    files: nullable(event.files),
  });

  if (!ended) return Result.fail({ refusal: STORE_WRITE_REFUSAL.FENCED });

  if (context.kind === CONVERSATION_KIND.AGENT) {
    yield* expireTurnApprovals(context.target.conversationId, event.turnId, settledAt);
  }

  if (
    context.kind === CONVERSATION_KIND.AGENT &&
    status === TURN_STATUS.SETTLED &&
    standing.value.cancelRequestedAt === null
  ) {
    const requeued = yield* requeueUntaken(context.target, event.turnId, settledAt, randomUUID);

    if (Option.isSome(requeued)) context.queued.push({ ...context.target, turnId: requeued.value });
  }

  if (context.kind === CONVERSATION_KIND.AGENT) {
    const { startedAt, queuedAt } = standing.value;
    context.settled.push({
      userId: context.target.userId,
      conversationId: context.target.conversationId,
      turnId: event.turnId,
      status,
      failure: failure ?? null,
      failureDetail: failureDetail ?? null,
      ranMs: Math.max(0, settledAt.getTime() - (startedAt ?? queuedAt).getTime()),
      switchPending: context.switchPending,
    });
    yield* quietTaskChecksArmed(QUIET_TASK_SUBJECT.CONVERSATION, context.target.conversationId);
  }

  const open = yield* journalRow(context, event.turnId);

  if (Option.isSome(open) && open.value.finishedAt !== null) {
    yield* reviseJournal({ id: open.value.id, conversationId: context.target.conversationId });
  }

  if (Option.isSome(open) && open.value.finishedAt === null) {
    const reason =
      event.status === RUN_STATUS.CANCELED ? UNANSWERED_REASON.CANCELED : UNANSWERED_REASON.ENDED;

    const keepsWords = context.kind === CONVERSATION_KIND.AGENT;

    const parts = open.value.parts.flatMap((part): Parts => {
      if (part.type === UI_PART_TYPE.TEXT) return keepsWords ? [part] : [];

      return isStoredToolPart(part) && !isSettledToolPartState(part.state)
        ? [unansweredToolPart(part, reason)]
        : [part];
    });

    yield* finishMessage({
      id: open.value.id,
      conversationId: context.target.conversationId,
      parts,
      finishedAt: settledAt,
    });
    holdJournal(context, event.turnId, { ...open.value, parts, finishedAt: settledAt }, false);
  }

  return Result.succeed(STORE_WRITE_EFFECT.WRITTEN);
});

const settleRetriedCalls = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  turnId: string,
  row: MessageRow,
): Effect.fn.Return<StoreWriteResult, StoreFailure, DatabaseServices> {
  const boundary = row.parts.findLastIndex((part) => part.type === UI_PART_TYPE.STEP_START);
  const dropsWords = context.kind === CONVERSATION_KIND.AGENT;

  const parts = row.parts.flatMap((part, index): Parts => {
    if (index <= boundary) return [part];

    if (dropsWords && part.type === UI_PART_TYPE.TEXT) return [];

    return isStoredToolPart(part) && !isSettledToolPartState(part.state)
      ? [unansweredToolPart(part, UNANSWERED_REASON.RETRIED)]
      : [part];
  });

  const settled =
    parts.length !== row.parts.length || parts.some((part, index) => part !== row.parts[index]);

  if (!settled || row.finishedAt !== null) return Result.succeed(STORE_WRITE_EFFECT.REPEATED);

  return yield* amendJournal(context, turnId, row, parts);
});

const stepStarted = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  event: Extract<RunEvent, { kind: typeof RUN_EVENT.STEP_STARTED }>,
): Effect.fn.Return<StoreWriteResult, StoreFailure, DatabaseServices> {
  const opened = yield* journal(context, event.turnId);

  if (Result.isFailure(opened)) return Result.fail(opened.failure);
  const row = opened.success;
  const held = row.parts.filter((part) => part.type === UI_PART_TYPE.STEP_START).length;

  if (held > event.step) return Result.succeed(STORE_WRITE_EFFECT.REPEATED);

  if (held === event.step) return yield* settleRetriedCalls(context, event.turnId, row);

  if (row.finishedAt !== null) return Result.fail({ refusal: STORE_WRITE_REFUSAL.FINISHED });

  return yield* amendJournal(context, event.turnId, row, [...row.parts, STEP_START_PART]);
});

const toolCallStarted = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  event: Extract<RunEvent, { kind: typeof RUN_EVENT.TOOL_CALL_STARTED }>,
): Effect.fn.Return<StoreWriteResult, StoreFailure, DatabaseServices> {
  const opened = yield* journal(context, event.turnId);

  if (Result.isFailure(opened)) return Result.fail(opened.failure);
  const row = opened.success;

  if (toolPartOf(row.parts, event.callId) !== undefined) {
    return Result.succeed(STORE_WRITE_EFFECT.REPEATED);
  }

  if (row.finishedAt !== null) return Result.fail({ refusal: STORE_WRITE_REFUSAL.FINISHED });

  return yield* amendJournal(context, event.turnId, row, [...row.parts, pendingToolPart(event)]);
});

const toolCallSettled = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  event: Extract<RunEvent, { kind: typeof RUN_EVENT.TOOL_CALL_SETTLED }>,
): Effect.fn.Return<StoreWriteResult, StoreFailure, DatabaseServices> {
  const standing = yield* journalRow(context, event.turnId);

  if (Option.isNone(standing)) {
    const turn = yield* turnRow(context, event.turnId);

    return Result.fail({
      refusal: Option.isNone(turn) ? STORE_WRITE_REFUSAL.NO_TURN : STORE_WRITE_REFUSAL.NO_CALL,
    });
  }

  const row = standing.value;
  const found = toolPartOf(row.parts, event.callId);

  if (found === undefined) return Result.fail({ refusal: STORE_WRITE_REFUSAL.NO_CALL });

  const settled = settledToolPart(
    event.input === undefined ? found.part : { ...found.part, input: event.input },
    event.settlement,
    event.canonical,
  );

  if (isSettledToolPartState(found.part.state)) {
    return isDeepStrictEqual(settled, found.part)
      ? Result.succeed(STORE_WRITE_EFFECT.REPEATED)
      : Result.fail({ refusal: STORE_WRITE_REFUSAL.FINISHED });
  }

  if (row.finishedAt !== null) return Result.fail({ refusal: STORE_WRITE_REFUSAL.FINISHED });
  const parts = [...row.parts];
  parts[found.index] = settled;

  return yield* amendJournal(context, event.turnId, row, parts);
});

const reasoningCompleted = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  event: Extract<RunEvent, { kind: typeof RUN_EVENT.REASONING_COMPLETED }>,
): Effect.fn.Return<StoreWriteResult, StoreFailure, DatabaseServices> {
  const { id } = event.item;

  if (!isWireString(id)) return Result.succeed(STORE_WRITE_EFFECT.IGNORED);
  const opened = yield* journal(context, event.turnId);

  if (Result.isFailure(opened)) return Result.fail(opened.failure);
  const row = opened.success;

  if (row.parts.some((part) => part.type === UI_PART_TYPE.REASONING && part.id === id)) {
    return Result.succeed(STORE_WRITE_EFFECT.REPEATED);
  }

  if (row.finishedAt !== null) return Result.fail({ refusal: STORE_WRITE_REFUSAL.FINISHED });

  return yield* amendJournal(context, event.turnId, row, [
    ...row.parts,
    reasoningPart(event.summary, id),
  ]);
});

const textDrafted = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  event: Extract<RunEvent, { kind: typeof RUN_EVENT.TEXT_DRAFTED }>,
): Effect.fn.Return<StoreWriteResult, StoreFailure, DatabaseServices> {
  const opened = yield* journal(context, event.turnId);

  if (Result.isFailure(opened)) return Result.fail(opened.failure);
  const row = opened.success;

  if (row.finishedAt !== null) return Result.fail({ refusal: STORE_WRITE_REFUSAL.FINISHED });

  const boundaries = row.parts.flatMap((part, index) =>
    part.type === UI_PART_TYPE.STEP_START ? [index] : [],
  );

  const start = boundaries[event.step - 1];

  if (start === undefined) return Result.succeed(STORE_WRITE_EFFECT.IGNORED);
  const end = boundaries[event.step] ?? row.parts.length;

  const at = row.parts.findIndex(
    (part, index) => index > start && index < end && part.type === UI_PART_TYPE.TEXT,
  );

  const held = row.parts[at];

  if (held?.type === UI_PART_TYPE.TEXT && held.text.length >= event.text.length) {
    return Result.succeed(STORE_WRITE_EFFECT.REPEATED);
  }

  const part = { type: UI_PART_TYPE.TEXT, text: event.text, state: UI_PART_STATE.DONE } as const;
  const parts = [...row.parts];

  if (at === -1) parts.splice(end, 0, part);
  else parts[at] = part;

  return yield* amendJournal(context, event.turnId, row, parts);
});

const activityChanged = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  event: Extract<RunEvent, { kind: typeof RUN_EVENT.ACTIVITY_CHANGED }>,
): Effect.fn.Return<StoreWriteResult, StoreFailure, DatabaseServices> {
  const opened = yield* journal(context, event.turnId);

  if (Result.isFailure(opened)) return Result.fail(opened.failure);
  const { id, finishedAt } = opened.success;

  if (finishedAt !== null) return Result.fail({ refusal: STORE_WRITE_REFUSAL.FINISHED });
  yield* updateMessageActivity({
    id,
    conversationId: context.target.conversationId,
    activity: event.activity,
  });

  return Result.succeed(STORE_WRITE_EFFECT.WRITTEN);
});

const messageCompleted = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  event: Extract<RunEvent, { kind: typeof RUN_EVENT.MESSAGE_COMPLETED }>,
): Effect.fn.Return<StoreWriteResult, StoreFailure, DatabaseServices> {
  const read = yield* admitted(context, event.message);

  if (Result.isFailure(read)) return Result.fail(read.failure);
  const message = read.success;

  if (message.role !== MESSAGE_ROLE.ASSISTANT) {
    const standing = yield* messageByClientId(context, message.id);

    if (Option.isSome(standing)) return Result.succeed(STORE_WRITE_EFFECT.REPEATED);
    const closed = yield* openTurn(context, event.turnId);

    if (Option.isSome(closed)) return Result.fail(closed.value);
    yield* insertMessage(context, {
      clientId: message.id,
      turnId: event.turnId,
      message,
      finishedAt: context.now,
    });

    return Result.succeed(STORE_WRITE_EFFECT.WRITTEN);
  }

  const opened = yield* journal(context, event.turnId);

  if (Result.isFailure(opened)) return Result.fail(opened.failure);
  const row = opened.success;

  if (row.finishedAt !== null) {
    return isDeepStrictEqual(row.parts, message.parts)
      ? Result.succeed(STORE_WRITE_EFFECT.REPEATED)
      : Result.fail({ refusal: STORE_WRITE_REFUSAL.FINISHED });
  }

  yield* completeMessage({
    id: row.id,
    conversationId: context.target.conversationId,
    parts: message.parts,
    metadata: nullable(message.metadata),
    finishedAt: context.now,
  });
  holdJournal(
    context,
    event.turnId,
    {
      id: row.id,
      parts: message.parts,
      metadata: nullable(message.metadata),
      finishedAt: context.now,
    },
    false,
  );
  yield* moveJournalBehindWhatFollowed(context, row.id);

  return Result.succeed(STORE_WRITE_EFFECT.WRITTEN);
});

function moveJournalBehindWhatFollowed(context: WriterContext, id: string): Write<void> {
  return Effect.gen(function* () {
    const followed = yield* findMessageFollowing({
      conversationId: context.target.conversationId,
      id,
    });

    if (Option.isNone(followed)) return;
    yield* moveMessage({ id, seq: yield* allocateMessageSeq(context) });
  });
}

type NoticeEvent = Extract<
  RunEvent,
  {
    kind:
      | typeof RUN_EVENT.USAGE_LIMIT_REACHED
      | typeof RUN_EVENT.CONNECTION_LOST
      | typeof RUN_EVENT.COMPACTED
      | typeof RUN_EVENT.GOAL;
  }
>;

type NoticePartType =
  | typeof USAGE_LIMIT_PART
  | typeof CONNECTION_LOST_PART
  | typeof COMPACTED_PART
  | typeof GOAL_PART;

const noticeKept = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  event: NoticeEvent,
  type: NoticePartType,
): Effect.fn.Return<StoreWriteResult, StoreFailure, DatabaseServices> {
  const opened = yield* journal(context, event.turnId);

  if (Result.isFailure(opened)) return Result.fail(opened.failure);
  const row = opened.success;
  const id = String(event.sequence);

  if (row.parts.some((part) => part.type === type && part.id === id)) {
    return Result.succeed(STORE_WRITE_EFFECT.REPEATED);
  }

  if (row.finishedAt !== null) return Result.fail({ refusal: STORE_WRITE_REFUSAL.FINISHED });

  return yield* amendJournal(context, event.turnId, row, [
    ...row.parts,
    { type, id, data: event.notice },
  ]);
});

const connectionRestored = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  event: Extract<RunEvent, { kind: typeof RUN_EVENT.CONNECTION_RESTORED }>,
): Effect.fn.Return<StoreWriteResult, StoreFailure, DatabaseServices> {
  const opened = yield* journal(context, event.turnId);

  if (Result.isFailure(opened)) return Result.fail(opened.failure);
  const row = opened.success;
  const id = String(event.lostSequence);
  const lost = row.parts.find((part) => part.type === CONNECTION_LOST_PART && part.id === id);

  if (lost === undefined || !("data" in lost)) return Result.succeed(STORE_WRITE_EFFECT.REPEATED);
  // SAFETY: a part of this type was written with its notice as `data`, which the read back holds to the vocabulary.
  const notice = lost.data as ConnectionLostNotice;

  if (notice.restoredAt !== null) return Result.succeed(STORE_WRITE_EFFECT.REPEATED);

  if (row.finishedAt !== null) return Result.fail({ refusal: STORE_WRITE_REFUSAL.FINISHED });
  const restored = { ...lost, data: { ...notice, restoredAt: event.restoredAt } };

  return yield* amendJournal(
    context,
    event.turnId,
    row,
    row.parts.map((part) => (part === lost ? restored : part)),
  );
});

const noticeMessage = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  part: Parts[number],
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  const id = randomUUID();
  yield* insertMessage(context, {
    clientId: id,
    turnId: undefined,
    message: {
      id,
      role: MESSAGE_ROLE.ASSISTANT,
      metadata: MODEL_AUTHORED,
      parts: [part],
    },
    finishedAt: context.now,
  });
});

function consume(context: WriterContext, event: RunEvent): Write<StoreWriteResult> {
  switch (event.kind) {
    case RUN_EVENT.TURN_STARTED:
      return turnStarted(context, event);
    case RUN_EVENT.TURN_ENDED:
      return turnEnded(context, event);
    case RUN_EVENT.STEP_STARTED:
      return stepStarted(context, event);
    case RUN_EVENT.TOOL_CALL_STARTED:
      return toolCallStarted(context, event);
    case RUN_EVENT.TOOL_CALL_SETTLED:
      return toolCallSettled(context, event);
    case RUN_EVENT.REASONING_COMPLETED:
      return reasoningCompleted(context, event);
    case RUN_EVENT.MESSAGE_COMPLETED:
      return messageCompleted(context, event);
    case RUN_EVENT.TEXT_DRAFTED:
      return textDrafted(context, event);
    case RUN_EVENT.ACTIVITY_CHANGED:
      return activityChanged(context, event);
    case RUN_EVENT.USAGE_LIMIT_REACHED:
      return noticeKept(context, event, USAGE_LIMIT_PART);
    case RUN_EVENT.CONNECTION_LOST:
      return noticeKept(context, event, CONNECTION_LOST_PART);
    case RUN_EVENT.CONNECTION_RESTORED:
      return connectionRestored(context, event);
    case RUN_EVENT.COMPACTED:
      return noticeKept(context, event, COMPACTED_PART);
    case RUN_EVENT.GOAL:
      return noticeKept(context, event, GOAL_PART);
  }
}

const enqueueTurn = /* @__PURE__ */ Effect.fn("web/enqueueTurn")(function* (
  context: WriterContext,
  enqueue: TurnEnqueue,
): Effect.fn.Return<TurnEnqueueResult, StoreFailure, DatabaseServices> {
  const turnId = enqueue.turnId ?? randomUUID();
  const standing = Option.isSome(yield* turnRow(context, turnId));
  yield* queueTurn(
    context.target,
    {
      turnId,
      origin: enqueue.origin,
      runtimeTurnId: nullable(enqueue.runtimeTurnId),
      model: nullable(enqueue.model),
      reasoningEffort: nullable(enqueue.reasoningEffort),
      promptHash: nullable(enqueue.promptHash),
      toolSetHash: nullable(enqueue.toolSetHash),
    },
    context.now,
    standing,
  );

  return Result.succeed({
    turnId,
    effect: standing ? STORE_WRITE_EFFECT.REPEATED : STORE_WRITE_EFFECT.WRITTEN,
  });
});

const placed = alias(messages, "placed");
const later = alias(messages, "later");

const findMessageFollowing = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, id: Schema.String }),
  Result: RowIdSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .select({ id: later.id })
        .from(placed)
        .innerJoin(
          later,
          and(eq(later.conversationId, placed.conversationId), gt(later.seq, placed.seq)),
        )
        .where(and(eq(placed.conversationId, key.conversationId), eq(placed.id, key.id)))
        .orderBy(asc(later.seq))
        .limit(1),
    ),
});

const moveMessage = SqlSchema.void({
  Request: Schema.Struct({ id: Schema.String, seq: Schema.Int }),
  execute: (row) =>
    Database.use((db) => db.update(messages).set({ seq: row.seq }).where(eq(messages.id, row.id))),
});

const findAwaitingLines = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String }),
  Result: Schema.Struct({
    id: Schema.String,
    clientId: Schema.String,
    parts: StoredPartsColumnSchema,
    withdrawn: Schema.Boolean,
    awaitsTurnId: Schema.NullOr(Schema.String),
  }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          clientId: messages.clientId,
          parts: messages.parts,
          withdrawn: sql<boolean>`${messages.withdrawnAt} is not null`,
          awaitsTurnId: messages.awaitsTurnId,
        })
        .from(messages)
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .where(
          and(
            eq(messages.conversationId, key.conversationId),
            eq(conversations.kind, CONVERSATION_KIND.AGENT),
            eq(messages.role, MESSAGE_ROLE.USER),
            isNull(messages.turnId),
            not(recordedSpokenLine(messages)),
            noReceiptOfLine(),
          ),
        )
        .orderBy(asc(messages.seq)),
    ),
});

const giveLineToTurn = SqlSchema.void({
  Request: Schema.Struct({
    id: Schema.String,
    conversationId: Schema.String,
    turnId: Schema.String,
    takenAfterStep: Schema.NullOr(Schema.Int),
  }),
  execute: (row) => {
    const bumped = bumpedRevision(row.conversationId);

    return Database.use((db) =>
      db
        .with(bumped)
        .update(messages)
        .set({
          turnId: row.turnId,
          takenAfterStep: row.takenAfterStep,
          revision: landedRevision(bumped),
          withdrawnAt: null,
        })
        .where(eq(messages.id, row.id)),
    );
  },
});

const stepsBegun = (context: WriterContext, turnId: string): Write<number | null> =>
  Effect.map(journalRow(context, turnId), (journal) => {
    if (Option.isNone(journal)) return null;
    const steps = journal.value.parts.filter((part) => part.type === UI_PART_TYPE.STEP_START);

    return steps.length === 0 ? null : steps.length;
  });

function coalescedRun<Row extends { readonly parts: Parts }>(
  awaiting: readonly Row[],
  received: string,
): readonly Row[] {
  for (let start = 0; start < awaiting.length; start += 1) {
    const pieces: string[] = [];

    for (const [offset, row] of awaiting.slice(start).entries()) {
      const parts = receivedPartsOf(row.parts);

      if (parts === undefined) break;
      pieces.push(...parts);
      const joined = pieces.join(COALESCED_LINE_SEPARATOR);

      if (joined === received) return awaiting.slice(start, start + offset + 1);

      if (!received.startsWith(joined)) break;
    }
  }

  return [];
}

function dispatchedWithinDeadline<A extends LineDispatched>(
  dispatch: Effect.Effect<A>,
  conversationId: string,
): Effect.Effect<A | false> {
  return Effect.gen(function* () {
    const running = yield* Effect.forkDetach(dispatch);

    const deadline = yield* Effect.forkDetach(
      Effect.andThen(Effect.sleep(AWAITING_LINE_DISPATCH_DEADLINE), Fiber.interrupt(running)),
    );

    const exit = yield* Fiber.await(running);
    yield* Fiber.interrupt(deadline);

    if (Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)) {
      yield* Effect.logError("a line's hand-over ran past its deadline and is read as not taken", {
        deadline: Duration.format(AWAITING_LINE_DISPATCH_DEADLINE),
      }).pipe(Effect.annotateLogs({ conversationId }));

      return false;
    }

    return yield* exit;
  });
}

function awaitedTurnOf(context: WriterContext): Write<AwaitedTurn | undefined> {
  return context.kind === CONVERSATION_KIND.AGENT
    ? awaitedTurn(context.target, context.now, randomUUID)
    : Effect.succeed(undefined);
}

type LineClaimed = Result.Result<
  | {
      readonly id: string;
      readonly txid: string;
      readonly claim: string;
      readonly queuedTurnId: string | undefined;
      readonly awaitsTurnId: string | undefined;
      readonly waitsOnDevice: boolean;
      readonly adopted?: readonly string[];
      readonly chat?: AwaitingChatMessage;
    }
  | { readonly id: string; readonly effect: typeof STORE_WRITE_EFFECT.REPEATED },
  typeof NO_CONVERSATION | typeof CONVERSATION_BUSY | MessageRefused | ChatRefused
>;

const claimLine = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  line: AwaitingLineWrite,
  place: number,
): Effect.fn.Return<
  LineClaimed,
  StoreFailure | DispatchClaimHeld | ChatMessageRefused,
  DatabaseServices
> {
  if (yield* dispatchClaimStands(context.target.conversationId, place)) {
    return yield* new DispatchClaimHeld();
  }

  const clientId = sentLineId(line.clientKey);
  yield* deleteWithdrawnLine({ conversationId: context.target.conversationId, clientId });
  yield* deleteStaleWithdrawnLines({
    conversationId: context.target.conversationId,
    before: new Date(context.now.getTime() - WITHDRAWN_LINE_KEEP_MS),
  });

  if (line.adopts !== undefined) {
    const adopted = yield* adoptedLines(context, { ...line, adopts: line.adopts }, clientId, place);

    if (adopted !== undefined) return adopted;
  }

  const standing = yield* messageByClientId(context, clientId);

  if (Option.isSome(standing)) {
    return Result.succeed({ id: standing.value.id, effect: STORE_WRITE_EFFECT.REPEATED });
  }

  const read = yield* admitted(context, {
    id: clientId,
    role: MESSAGE_ROLE.USER,
    metadata: line.metadata ?? TYPED_LINE_METADATA,
    parts: lineParts(line.text, line.attachments ?? [], line.mentioned),
  });

  if (Result.isFailure(read)) return Result.fail(read.failure);
  const awaited = yield* awaitedTurnOf(context);

  const { id, txid } = yield* insertMessage(context, {
    clientId: read.success.id,
    turnId: undefined,
    message: read.success,
    finishedAt: context.now,
    sender: line.sender,
    awaitsTurnId: awaited?.turnId,
  });

  if (line.chat !== undefined) yield* chatMessageOfLine(context, line, line.chat, id, awaited);
  const claim = yield* takeDispatchClaim(context.target.conversationId, place, id);

  return Result.succeed({
    id,
    txid,
    claim,
    queuedTurnId: awaited?.queued === true ? awaited.turnId : undefined,
    awaitsTurnId: awaited?.turnId,
    waitsOnDevice: awaited?.waitsOnDevice === true,
    ...(line.chat === undefined ? undefined : { chat: line.chat }),
  });
});

const chatMessageOfLine = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  line: AwaitingLineWrite,
  chat: AwaitingChatMessage,
  lineId: string,
  awaited: AwaitedTurn | undefined,
): Effect.fn.Return<void, StoreFailure | ChatMessageRefused, DatabaseServices> {
  const attachments = (line.attachments ?? []).map(
    (file): ManagerChatAttachment =>
      file.kept !== undefined && "id" in file.kept
        ? {
            id: file.kept.id,
            mediaType: file.mediaType,
            name: file.name,
            ...(file.kept.width === undefined || file.kept.height === undefined
              ? undefined
              : { width: file.kept.width, height: file.kept.height }),
          }
        : { name: file.name, mediaType: file.mediaType, url: dataUrl(file.mediaType, file.data) },
  );

  const written = yield* writeManagerChatMessage(yield* memberDb(chat.userId), {
    agentId: chat.agentId,
    id: chat.id,
    clientKey: line.clientKey,
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: chat.authorUserId,
    authorName: chat.authorName,
    viaClientId:
      line.sender.kind === MESSAGE_SENDER.MEMBER && line.sender.userId === chat.authorUserId
        ? (line.sender.viaClientId ?? null)
        : null,
    text: chat.text ?? line.text,
    attachments,
    inReplyTo: chat.inReplyTo,
    broadcast: false,
    turnId: awaited?.turnId ?? null,
    lineId,
    inboxMessageId: chat.inboxMessageId ?? null,
    now: context.now,
  });

  if (written.status !== MANAGER_CHAT_OUTCOME.DONE) {
    return yield* new ChatMessageRefused({ chat: written.status });
  }
});

function callLineAuthor(line: VoiceLineWrite) {
  return line.speaker === VOICE_SPEAKER.CALLER
    ? MESSAGE_AUTHOR.DEVELOPER
    : MESSAGE_AUTHOR.VOICE_MODEL;
}

function widerEnd(
  pick: (a: number, b: number) => number,
  standing: number | undefined,
  given: number | undefined,
): number | undefined {
  if (standing === undefined) return given;

  if (given === undefined) return standing;

  return pick(standing, given);
}

function spanOf(metadata: StoredMessageMetadata | null) {
  return metadata !== null && "to_ms" in metadata
    ? { fromMs: metadata.from_ms, toMs: metadata.to_ms }
    : { fromMs: undefined, toMs: undefined };
}

function callLineMetadata(
  line: VoiceLineWrite,
  standing: StoredMessageMetadata | null,
): StoredMessageMetadata {
  const stood = spanOf(standing);
  const fromMs = widerEnd(Math.min, stood.fromMs, line.fromMs);
  const toMs = widerEnd(Math.max, stood.toMs, line.toMs);

  return {
    ...(standing ?? {
      author: callLineAuthor(line),
      channel: MESSAGE_CHANNEL.VOICE,
      voice_session_id: line.callId,
      line_key: line.key,
    }),
    ...(fromMs === undefined || toMs === undefined ? undefined : { from_ms: fromMs, to_ms: toMs }),
    ...(line.eventId === undefined ? undefined : { event_id: line.eventId }),
  };
}

function grownPast(parts: Parts, text: string): boolean {
  const [part] = parts;

  return (
    parts.length === 1 &&
    part?.type === UI_PART_TYPE.TEXT &&
    part.text.length > text.length &&
    part.text.startsWith(text)
  );
}

function sameCallLine(
  standing: { readonly role: string; readonly metadata: StoredMessageMetadata | null },
  line: VoiceLineWrite,
): boolean {
  const role = line.speaker === VOICE_SPEAKER.CALLER ? MESSAGE_ROLE.USER : MESSAGE_ROLE.ASSISTANT;
  const { metadata } = standing;

  return (
    standing.role === role &&
    metadata !== null &&
    "voice_session_id" in metadata &&
    metadata.voice_session_id === line.callId &&
    "author" in metadata &&
    metadata.author === callLineAuthor(line)
  );
}

function chatLineOf(context: WriterContext, line: VoiceLineWrite): Write<void> {
  const caller = line.speaker === VOICE_SPEAKER.CALLER;

  if (caller && line.sender.kind !== MESSAGE_SENDER.MEMBER) return Effect.void;
  const callerId = caller && line.sender.kind === MESSAGE_SENDER.MEMBER ? line.sender.userId : null;

  return Effect.asVoid(
    Effect.flatMap(memberDb(context.target.userId), (db) =>
      growManagerChatLine(db, {
        conversationId: context.target.conversationId,
        callId: line.callId,
        clientKey: line.key,
        callerId,
        text: line.text,
        now: context.now,
      }),
    ),
  );
}

const recordVoiceLine = /* @__PURE__ */ Effect.fn("web/recordVoiceLine")(function* (
  context: WriterContext,
  given: VoiceLineWrite,
): Effect.fn.Return<VoiceLineWritten, StoreFailure, DatabaseServices> {
  const line = { ...given, text: wellFormedSoFar(given.text) };
  const clientId = sentLineId(line.key);
  const standing = yield* findCallLine({ conversationId: context.target.conversationId, clientId });
  const parts = [{ type: UI_PART_TYPE.TEXT, text: line.text, state: UI_PART_STATE.DONE }];

  if (Option.isSome(standing) && !sameCallLine(standing.value, line)) {
    return Result.fail(LINE_KEY_TAKEN);
  }

  const metadata = callLineMetadata(line, Option.isSome(standing) ? standing.value.metadata : null);

  const read = yield* admitted(context, {
    id: clientId,
    role: line.speaker === VOICE_SPEAKER.CALLER ? MESSAGE_ROLE.USER : MESSAGE_ROLE.ASSISTANT,
    metadata,
    parts,
  });

  if (Result.isFailure(read)) return Result.fail(read.failure);

  if (Option.isNone(standing)) {
    const { txid } = yield* insertMessage(context, {
      clientId,
      turnId: undefined,
      message: read.success,
      finishedAt: context.now,
      ...(line.speaker === VOICE_SPEAKER.CALLER ? { sender: line.sender } : undefined),
    });

    yield* chatLineOf(context, line);

    return Result.succeed({ effect: STORE_WRITE_EFFECT.WRITTEN, txid });
  }

  if (
    isDeepStrictEqual(standing.value.parts, read.success.parts) ||
    grownPast(standing.value.parts, line.text)
  ) {
    return Result.succeed({ effect: STORE_WRITE_EFFECT.REPEATED });
  }

  yield* completeMessage({
    id: standing.value.id,
    conversationId: context.target.conversationId,
    parts: read.success.parts,
    metadata,
    finishedAt: context.now,
  });

  yield* chatLineOf(context, line);

  return Result.succeed({ effect: STORE_WRITE_EFFECT.WRITTEN });
});

const adoptedLines = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  line: AwaitingLineWrite & { readonly adopts: readonly string[] },
  clientId: string,
  place: number,
): Effect.fn.Return<LineClaimed | undefined, StoreFailure, DatabaseServices> {
  const recorded = yield* findRecordedCallerLines({
    conversationId: context.target.conversationId,
    clientIds: line.adopts.map(sentLineId),
  });

  const newest = recorded.find((row) => row.clientId === clientId);

  if (newest === undefined) return undefined;

  const delegationId =
    line.metadata !== undefined && "delegation_id" in line.metadata
      ? line.metadata.delegation_id
      : undefined;

  const awaited = yield* awaitedTurnOf(context);
  let txid: string | undefined;

  for (const row of recorded) {
    const metadata =
      row.metadata === null || delegationId === undefined
        ? row.metadata
        : { ...row.metadata, delegation_id: delegationId };

    if (metadata === null) continue;

    const adopted = yield* adoptCallerLine({
      id: row.id,
      conversationId: context.target.conversationId,
      metadata,
      awaitsTurnId: row.id === newest.id ? (awaited?.turnId ?? null) : null,
    });

    if (row.id === newest.id) txid = Option.getOrUndefined(adopted)?.txid;
  }

  const claim = yield* takeDispatchClaim(context.target.conversationId, place, newest.id);
  const written = yield* required(Option.fromUndefinedOr(txid), "the adopted line answered no row");

  return Result.succeed({
    id: newest.id,
    txid: written,
    claim,
    queuedTurnId: awaited?.queued === true ? awaited.turnId : undefined,
    awaitsTurnId: awaited?.turnId,
    waitsOnDevice: awaited?.waitsOnDevice === true,
    adopted: recorded.map((row) => row.id),
  });
});

const withdrawUntakenLine = SqlSchema.findAll({
  Request: Schema.Struct({ conversationId: Schema.String, id: Schema.String, now: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ conversationId, id, now }) =>
    Database.use((db) =>
      db
        .update(messages)
        .set({ withdrawnAt: now })
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.id, id),
            isNull(messages.turnId),
          ),
        )
        .returning({ id: messages.id }),
    ),
});

const deleteWithdrawnLine = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String, clientId: Schema.String }),
  execute: ({ conversationId, clientId }) =>
    Database.use((db) =>
      db
        .delete(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.clientId, clientId),
            isNull(messages.turnId),
            isNotNull(messages.withdrawnAt),
          ),
        ),
    ),
});

const deleteStaleWithdrawnLines = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String, before: Schema.Date }),
  execute: ({ conversationId, before }) =>
    Database.use((db) =>
      db
        .delete(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            turnlessUserLine(messages),
            lt(messages.withdrawnAt, before),
          ),
        ),
    ),
});

const markLineWithdrawn = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ conversationId }) =>
    Database.use((db) =>
      db
        .update(conversations)
        .set({
          journalRevision: sql`${conversations.journalRevision} + 1`,
          rewoundRevision: sql`${conversations.journalRevision} + 1`,
        })
        .where(eq(conversations.id, conversationId)),
    ),
});

function refusalKept(
  dispatched: Exclude<LineDispatched, typeof LINE_GATHERS>,
  claimed: { readonly queuedTurnId: string | undefined; readonly adopted?: readonly string[] },
): { readonly turnId: string; readonly line: LineRefused } | undefined {
  if (dispatched === true || dispatched === false || dispatched === LINE_WAITS_ON_DEVICE) {
    return undefined;
  }

  if (claimed.adopted !== undefined || claimed.queuedTurnId === undefined) return undefined;

  return { turnId: claimed.queuedTurnId, line: dispatched };
}

function recordedLine(
  target: ConversationTarget,
  claimed: {
    readonly id: string;
    readonly claim: string;
    readonly queuedTurnId: string | undefined;
    readonly adopted?: readonly string[];
    readonly chat?: AwaitingChatMessage;
  },
  kept: boolean,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return recordedWithinExpiry(
    transactionArmingDueChecks(
      Effect.gen(function* () {
        yield* releaseDispatchClaim(target.conversationId, claimed.claim);

        if (kept) return;

        if (claimed.adopted !== undefined) {
          yield* releaseCallerLines({
            conversationId: target.conversationId,
            ids: claimed.adopted,
          });
        } else {
          const removed = yield* withdrawUntakenLine({
            conversationId: target.conversationId,
            id: claimed.id,
            now: yield* DateTime.nowAsDate,
          });

          if (removed.length > 0)
            yield* markLineWithdrawn({ conversationId: target.conversationId });
        }

        if (claimed.chat !== undefined) {
          yield* deleteDroppedManagerChat(
            yield* memberDb(claimed.chat.userId),
            claimed.chat.agentId,
            {
              turnIds: [],
              lineIds: [claimed.id],
              lineKeys: [],
            },
          );
        }

        if (claimed.queuedTurnId !== undefined) {
          yield* dropAwaitingNothing(target, [claimed.queuedTurnId]);
        }
      }),
    ),
  );
}

const newerTurn = alias(turns, "newer_turn");

const failedAwaited = alias(turns, "failed_awaited");

const takenLater = alias(messages, "taken_later");

const LostLineSchema = Schema.Struct({
  id: Schema.String,
  clientId: Schema.String,
  parts: StoredPartsColumnSchema,
  sender: Schema.NullOr(messageSenderSchema),
  senderUserId: Schema.NullOr(Schema.String),
  metadata: Schema.NullOr(MessageMetadataColumnSchema),
});

const findOpeningLine = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...ConversationTargetSchema.fields, turnId: Schema.String }),
  Result: LostLineSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          clientId: messages.clientId,
          parts: messages.parts,
          sender: messages.sender,
          senderUserId: messages.senderUserId,
          metadata: messages.metadata,
        })
        .from(messages)
        .where(
          and(
            eq(messages.userId, key.userId),
            eq(messages.conversationId, key.conversationId),
            eq(messages.turnId, key.turnId),
            eq(messages.role, MESSAGE_ROLE.USER),
          ),
        )
        .orderBy(asc(messages.seq))
        .limit(1),
    ),
});

const findSentLine = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...ConversationTargetSchema.fields, id: Schema.String }),
  Result: LostLineSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          clientId: messages.clientId,
          parts: messages.parts,
          sender: messages.sender,
          senderUserId: messages.senderUserId,
          metadata: messages.metadata,
        })
        .from(messages)
        .where(
          and(
            eq(messages.userId, key.userId),
            eq(messages.conversationId, key.conversationId),
            eq(messages.id, key.id),
            eq(messages.role, MESSAGE_ROLE.USER),
            isNotNull(messages.turnId),
          ),
        )
        .limit(1),
    ),
});

export function readSentLine(
  target: ConversationTarget,
  id: string,
): Effect.Effect<Option.Option<LostLine>, StoreFailure, DatabaseServices> {
  return findSentLine({ ...target, id });
}

export function turnOpeningLine(
  target: ConversationTarget,
  turnId: string,
): Effect.Effect<Option.Option<LostLine>, StoreFailure, DatabaseServices> {
  return findOpeningLine({ ...target, turnId });
}

const findTurnWaitingLines = SqlSchema.findAll({
  Request: Schema.Struct({ ...ConversationTargetSchema.fields, turnId: Schema.String }),
  Result: LostLineSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          clientId: messages.clientId,
          parts: messages.parts,
          sender: messages.sender,
          senderUserId: messages.senderUserId,
          metadata: messages.metadata,
        })
        .from(messages)
        .where(
          and(
            eq(messages.userId, key.userId),
            eq(messages.conversationId, key.conversationId),
            eq(messages.awaitsTurnId, key.turnId),
            isNull(messages.turnId),
            isNull(messages.withdrawnAt),
            eq(messages.role, MESSAGE_ROLE.USER),
          ),
        )
        .orderBy(asc(messages.seq)),
    ),
});

export function turnWaitingLines(
  target: ConversationTarget,
  turnId: string,
): Effect.Effect<readonly LostLine[], StoreFailure, DatabaseServices> {
  return findTurnWaitingLines({ ...target, turnId });
}

const findUnsentTurnLines = SqlSchema.findAll({
  Request: Schema.Struct({ ...ConversationTargetSchema.fields, agentId: Schema.String }),
  Result: LostLineSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          clientId: messages.clientId,
          parts: messages.parts,
          sender: messages.sender,
          senderUserId: messages.senderUserId,
          metadata: messages.metadata,
        })
        .from(messages)
        .innerJoin(turns, and(eq(turns.id, messages.awaitsTurnId), unstartedTurn()))
        .where(
          and(
            eq(messages.userId, key.userId),
            eq(messages.conversationId, key.conversationId),
            eq(messages.role, MESSAGE_ROLE.USER),
            isNull(messages.turnId),
            isNull(messages.withdrawnAt),
            notExists(
              queryBuilder
                .select({ id: runnerLine.id })
                .from(runnerLine)
                .where(
                  and(
                    eq(runnerLine.agentId, key.agentId),
                    sql`${runnerLine.lineId}::text = ${messages.clientId}`,
                  ),
                ),
            ),
            notExists(
              queryBuilder
                .select({ id: deviceAgentLine.id })
                .from(deviceAgentLine)
                .where(
                  and(
                    eq(deviceAgentLine.userId, key.userId),
                    eq(deviceAgentLine.agentId, key.agentId),
                    inArray(deviceAgentLine.kind, [
                      DEVICE_AGENT_LINE_KIND.LAUNCH,
                      DEVICE_AGENT_LINE_KIND.MESSAGE,
                    ]),
                    gte(deviceAgentLine.createdAt, messages.createdAt),
                  ),
                ),
            ),
          ),
        )
        .orderBy(asc(messages.seq)),
    ),
});

export function unsentTurnLines(
  target: ConversationTarget,
  agentId: string,
): Effect.Effect<readonly LostLine[], StoreFailure, DatabaseServices> {
  return findUnsentTurnLines({ ...target, agentId });
}

const findLostLines = SqlSchema.findAll({
  Request: ConversationTargetSchema,
  Result: LostLineSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          clientId: messages.clientId,
          parts: messages.parts,
          sender: messages.sender,
          senderUserId: messages.senderUserId,
          metadata: messages.metadata,
        })
        .from(messages)
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .innerJoin(
          failedAwaited,
          and(
            eq(failedAwaited.id, messages.awaitsTurnId),
            eq(failedAwaited.status, TURN_STATUS.FAILED),
            sql`${failedAwaited.failure} is distinct from ${TURN_FAILURE.SESSION_ENDED}`,
          ),
        )
        .innerJoin(
          turns,
          and(
            eq(turns.conversationId, messages.conversationId),
            eq(turns.status, TURN_STATUS.FAILED),
            sql`${turns.failure} is distinct from ${TURN_FAILURE.SESSION_ENDED}`,
          ),
        )
        .where(
          and(
            eq(messages.userId, key.userId),
            eq(messages.conversationId, key.conversationId),
            eq(conversations.kind, CONVERSATION_KIND.AGENT),
            eq(messages.role, MESSAGE_ROLE.USER),
            isNull(messages.turnId),
            isNull(messages.withdrawnAt),
            not(recordedSpokenLine(messages)),
            noReceiptOfLine(),
            notExists(
              queryBuilder
                .select({ id: newerTurn.id })
                .from(newerTurn)
                .where(
                  and(
                    eq(newerTurn.conversationId, turns.conversationId),
                    sql`(${newerTurn.queuedAt}, ${newerTurn.id}) > (${turns.queuedAt}, ${turns.id})`,
                  ),
                ),
            ),
            notExists(
              queryBuilder
                .select({ id: takenLater.id })
                .from(takenLater)
                .where(
                  and(
                    eq(takenLater.conversationId, messages.conversationId),
                    eq(takenLater.role, MESSAGE_ROLE.USER),
                    isNotNull(takenLater.turnId),
                    sql`${takenLater.turnId} <> ${turns.id}`,
                    gt(takenLater.seq, messages.seq),
                  ),
                ),
            ),
          ),
        )
        .orderBy(asc(messages.seq)),
    ),
});

const findCutOffLines = SqlSchema.findAll({
  Request: Schema.Struct({ ...ConversationTargetSchema.fields, turnId: Schema.String }),
  Result: LostLineSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          clientId: messages.clientId,
          parts: messages.parts,
          sender: messages.sender,
          senderUserId: messages.senderUserId,
          metadata: messages.metadata,
        })
        .from(messages)
        .innerJoin(
          failedAwaited,
          and(
            eq(failedAwaited.id, messages.awaitsTurnId),
            eq(failedAwaited.status, TURN_STATUS.FAILED),
          ),
        )
        .where(
          and(
            eq(messages.userId, key.userId),
            eq(messages.conversationId, key.conversationId),
            eq(messages.awaitsTurnId, key.turnId),
            eq(messages.role, MESSAGE_ROLE.USER),
            isNull(messages.turnId),
            isNull(messages.withdrawnAt),
            not(recordedSpokenLine(messages)),
            noReceiptOfLine(),
          ),
        )
        .orderBy(asc(messages.seq)),
    ),
});

export function cutOffTurnLines(
  target: ConversationTarget,
  turnId: string,
): Effect.Effect<readonly LostLine[], StoreFailure, DatabaseServices> {
  return findCutOffLines({ ...target, turnId });
}

const LinePlaceSchema = Schema.Struct({
  seq: Schema.Number,
  createdAt: Schema.Date,
  placedAt: Schema.Date,
});

type LinePlace = typeof LinePlaceSchema.Type;

const findAwaitingPlace = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, id: Schema.String }),
  Result: Schema.Struct({
    ...LinePlaceSchema.fields,
    awaitsTurnId: Schema.NullOr(Schema.String),
  }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          seq: messages.seq,
          createdAt: messages.createdAt,
          placedAt: messages.placedAt,
          awaitsTurnId: messages.awaitsTurnId,
        })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, key.conversationId),
            eq(messages.id, key.id),
            isNull(messages.turnId),
            isNull(messages.withdrawnAt),
          ),
        ),
    ),
});

const placeAwaitingLine = SqlSchema.void({
  Request: Schema.Struct({
    conversationId: Schema.String,
    id: Schema.String,
    place: LinePlaceSchema,
  }),
  execute: ({ conversationId, id, place }) =>
    Database.use((db) =>
      db
        .update(messages)
        .set(place)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.id, id),
            isNull(messages.turnId),
          ),
        ),
    ),
});

interface LostLineStood {
  readonly place: LinePlace;
  readonly awaitsTurnId: string | null;
}

type ResendClaimed = Result.Result<
  Option.Option<{
    readonly claim: string;
    readonly was: LostLineStood;
    readonly queuedTurnId: string | undefined;
    readonly awaitsTurnId: string;
    readonly waitsOnDevice: boolean;
  }>,
  typeof NO_CONVERSATION | typeof CONVERSATION_BUSY
>;

const claimResend = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  id: string,
  place: number,
): Effect.fn.Return<ResendClaimed, StoreFailure | DispatchClaimHeld, DatabaseServices> {
  const { conversationId } = context.target;

  if (yield* dispatchClaimStands(conversationId, place)) return yield* new DispatchClaimHeld();
  const found = yield* findAwaitingPlace({ conversationId, id });

  if (Option.isNone(found)) return Result.succeed(Option.none());
  const { awaitsTurnId, ...was } = found.value;
  const seq = yield* allocateMessageSeq(context);
  yield* placeAwaitingLine({
    conversationId,
    id,
    place: { seq, createdAt: context.now, placedAt: context.now },
  });
  const awaited = yield* awaitedTurn(context.target, context.now, randomUUID);
  yield* awaitTurn(conversationId, [id], awaited.turnId);
  yield* markLineWithdrawn({ conversationId });
  const claim = yield* takeDispatchClaim(conversationId, place, id);

  return Result.succeed(
    Option.some({
      claim,
      was: { place: was, awaitsTurnId },
      queuedTurnId: awaited.queued ? awaited.turnId : undefined,
      awaitsTurnId: awaited.turnId,
      waitsOnDevice: awaited.waitsOnDevice,
    }),
  );
});

function recordedResend(
  target: ConversationTarget,
  id: string,
  claimed: {
    readonly claim: string;
    readonly was: LostLineStood;
    readonly queuedTurnId: string | undefined;
  },
  taken: boolean,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return recordedWithinExpiry(
    transactionArmingDueChecks(
      Effect.gen(function* () {
        yield* releaseDispatchClaim(target.conversationId, claimed.claim);

        if (taken) return;
        yield* placeAwaitingLine({
          conversationId: target.conversationId,
          id,
          place: claimed.was.place,
        });
        yield* awaitTurn(target.conversationId, [id], claimed.was.awaitsTurnId);

        if (claimed.queuedTurnId !== undefined) {
          yield* dropAwaitingNothing(target, [claimed.queuedTurnId]);
        }

        yield* markLineWithdrawn({ conversationId: target.conversationId });
      }),
    ),
  );
}

const requeueLine = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  lineId: string,
): Effect.fn.Return<Result.Result<boolean, never>, StoreFailure, DatabaseServices> {
  const found = yield* findAwaitingPlace({
    conversationId: context.target.conversationId,
    id: lineId,
  });

  if (Option.isNone(found)) return Result.succeed(false);
  const awaited = yield* awaitedTurn(context.target, context.now, randomUUID);
  yield* awaitTurn(context.target.conversationId, [lineId], awaited.turnId);

  if (awaited.queued) context.queued.push({ ...context.target, turnId: awaited.turnId });

  return Result.succeed(true);
});

const takeAwaitingLine = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  take: AwaitingLineTake,
): Effect.fn.Return<AwaitingLineTaken, StoreFailure, DatabaseServices> {
  if (Option.isNone(yield* turnRow(context, take.turnId))) return Result.fail(NO_TURN);

  const awaiting = yield* findAwaitingLines({ conversationId: context.target.conversationId });

  const runAmong = (lines: typeof awaiting) =>
    "clientId" in take
      ? lines.filter((line) => line.clientId === take.clientId)
      : coalescedRun(lines, take.text);

  const standing = runAmong(awaiting.filter((line) => !line.withdrawn));
  const widened = runAmong(awaiting);
  const run = widened.length > standing.length ? widened : standing;
  const takenAfterStep = run.length === 0 ? null : yield* stepsBegun(context, take.turnId);

  for (const line of run) {
    yield* giveLineToTurn({
      id: line.id,
      conversationId: context.target.conversationId,
      turnId: take.turnId,
      takenAfterStep,
    });
  }

  const awaited = new Set(run.flatMap((line) => line.awaitsTurnId ?? []));
  awaited.delete(take.turnId);
  yield* dropAwaitingNothing(context.target, [...awaited]);

  return Result.succeed(run.map((line) => line.id));
});

function noteStanding(
  standing: {
    readonly turnId: string | null;
    readonly startedAt: Date | null;
    readonly status: TurnStatus | null;
  },
  turnId: string,
): NoteStanding {
  if (standing.startedAt !== null) return NOTE_STANDING.REACHED;

  if (standing.turnId === turnId) return NOTE_STANDING.UNREACHED;

  return TURN_UNFINISHED.some((open) => open === standing.status)
    ? NOTE_STANDING.REACHED
    : NOTE_STANDING.UNREACHED;
}

const noteTurn = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  note: TurnNoteWrite,
): Effect.fn.Return<TurnNoted, StoreFailure, DatabaseServices> {
  const clientId = sentLineId(note.clientKey);

  const standing = yield* findNoteTurnStart({
    conversationId: context.target.conversationId,
    clientId,
  });

  if (Option.isSome(standing)) return Result.succeed(noteStanding(standing.value, note.turnId));

  if (Option.isNone(yield* turnRow(context, note.turnId))) return Result.fail(NO_TURN);

  const read = yield* admitted(context, {
    id: clientId,
    role: MESSAGE_ROLE.USER,
    metadata: note.metadata,
    parts: lineParts(note.text, [], undefined),
  });

  if (Result.isFailure(read)) return Result.fail(read.failure);

  yield* insertMessage(context, {
    clientId: read.success.id,
    turnId: note.turnId,
    message: read.success,
    finishedAt: context.now,
    sender: note.sender,
  });

  return Result.succeed(NOTE_STANDING.WRITTEN);
});

const requestTurnCancel = /* @__PURE__ */ Effect.fn("web/requestTurnCancel")(function* (
  context: WriterContext,
  cancel: TurnCancelRequest,
): Effect.fn.Return<TurnCancelResult, StoreFailure, DatabaseServices> {
  if (Option.isNone(yield* turnRow(context, cancel.turnId))) return Result.fail(NO_TURN);

  const stamped = yield* stopTurn(context.target, {
    turnId: cancel.turnId,
    at: cancel.at,
    key: cancel.key ?? null,
    by: cancel.by ?? null,
  });

  return Result.succeed(stamped ? STORE_WRITE_EFFECT.WRITTEN : STORE_WRITE_EFFECT.REPEATED);
});

function settledAfterCommit(
  settled: readonly SettledAgentTurn[],
): Effect.Effect<void, never, DatabaseServices> {
  if (settled.length === 0) return Effect.void;

  return Effect.flatMap(Effect.serviceOption(SettledTurnListener), (listener) =>
    Option.isNone(listener)
      ? Effect.void
      : Effect.forEach(settled, listener.value.heard, { discard: true }),
  );
}

function queuedAfterCommit(
  queued: readonly QueuedAgentTurn[],
): Effect.Effect<void, never, DatabaseServices> {
  if (queued.length === 0) return Effect.void;

  return Effect.flatMap(Effect.serviceOption(QueuedTurnListener), (listener) =>
    Option.isNone(listener)
      ? Effect.void
      : Effect.forEach(queued, listener.value.heard, { discard: true }),
  );
}

function handedOver<A>(
  target: ConversationTarget,
  queuedTurnId: string | undefined,
  dispatch: Effect.Effect<A>,
): Effect.Effect<A, never, DatabaseServices> {
  if (queuedTurnId === undefined) return dispatch;

  return Effect.flatMap(Effect.serviceOption(HandOverListener), (listener) =>
    Option.isNone(listener)
      ? dispatch
      : Effect.map(
          Effect.all([listener.value.starting({ ...target, turnId: queuedTurnId }), dispatch], {
            concurrency: "unbounded",
          }),
          ([, dispatched]) => dispatched,
        ),
  );
}

function startedAfterCommit(
  started: readonly StartedAgentTurn[],
): Effect.Effect<void, never, DatabaseServices> {
  if (started.length === 0) return Effect.void;

  return Effect.flatMap(Effect.serviceOption(StartedTurnListener), (listener) =>
    Option.isNone(listener)
      ? Effect.void
      : Effect.forEach(started, listener.value.heard, { discard: true }),
  );
}

function pausedAfterCommit(
  paused: readonly PausedAgentTurn[],
): Effect.Effect<void, never, DatabaseServices> {
  if (paused.length === 0) return Effect.void;

  return Effect.flatMap(Effect.serviceOption(PausedTurnListener), (listener) =>
    Option.isNone(listener)
      ? Effect.void
      : Effect.forEach(paused, listener.value.heard, { discard: true }),
  );
}

const heldPausing = /* @__PURE__ */ Effect.fnUntraced(function* (
  context: WriterContext,
  reason: TurnPause,
  hold: Write<readonly string[]>,
) {
  const { target } = context;
  const pausedBefore = new Set(yield* pausedTurnIds(target.conversationId));
  const held = yield* hold;

  for (const turnId of held) {
    if (!pausedBefore.has(turnId)) context.paused.push({ ...target, turnId, reason });
  }

  return held;
});

export function storeWriter({ tools }: StoreWriterOptions): Effect.Effect<StoreWriter> {
  function contextOf(
    target: ConversationTarget,
    row: Pick<WriterContext, "kind" | "switchPending">,
    after: AfterCommit,
  ): Effect.Effect<WriterContext> {
    return Effect.map(DateTime.nowAsDate, (now) => ({
      tools,
      now,
      target,
      kind: row.kind,
      switchPending: row.switchPending,
      journals: new Map(),
      ...after,
    }));
  }

  function locked<A, E = never>(
    target: ConversationTarget,
    write: (context: WriterContext) => Effect.Effect<A, StoreFailure | E, DatabaseServices>,
    absent: () => A,
  ): Effect.Effect<A, StoreFailure | E, DatabaseServices> {
    return Effect.suspend(() => {
      const after: AfterCommit = { settled: [], queued: [], started: [], paused: [] };

      return transactionArmingDueChecks(
        Effect.gen(function* () {
          const row = yield* lockConversation(target);

          return yield* lockedWrite(target, row, after, write, absent);
        }),
      ).pipe(
        Effect.tap(() =>
          Effect.all(
            [
              startedAfterCommit(after.started),
              pausedAfterCommit(after.paused),
              settledAfterCommit(after.settled),
              queuedAfterCommit(after.queued),
            ],
            { discard: true },
          ),
        ),
      );
    });
  }

  function refusedTurnEnded(
    target: ConversationTarget,
    turnId: string,
    { refused, unwatched }: LineRefused,
  ): Write<boolean> {
    return Effect.gen(function* () {
      const ended = yield* locked<StoreWriteResult>(
        target,
        (context) =>
          Effect.tap(
            consume(context, {
              kind: RUN_EVENT.TURN_ENDED,
              conversationId: sessionKey(target.conversationId),
              turnId,
              sequence: 1,
              status: RUN_STATUS.FAILED,
              ...refused,
              responseIds: [],
              at: context.now.getTime(),
            }),
            () =>
              Effect.sync(() => {
                const at = context.settled.findIndex((each) => each.turnId === turnId);
                const settled = context.settled[at];

                if (settled !== undefined && unwatched !== true)
                  context.settled[at] = { ...settled, handOverRefused: true };
              }),
          ),
        () => Result.fail(NO_CONVERSATION),
      );

      if (Result.isSuccess(ended)) return true;

      yield* Effect.logWarning(
        `a refused line's turn was not failed, so the line is withdrawn: ${ended.failure.refusal}`,
      ).pipe(Effect.annotateLogs({ conversationId: target.conversationId, turnId }));

      return false;
    });
  }

  function heldForDevice(
    target: ConversationTarget,
    claimed: { readonly claim: string; readonly awaitsTurnId: string | undefined },
  ): Write<boolean> {
    return writer.holdQueuedTurnsForDevice(target).pipe(
      Effect.map(
        (held) =>
          Result.isSuccess(held) && held.success.some((turnId) => turnId === claimed.awaitsTurnId),
      ),
      Effect.tapCause(() =>
        Effect.ignore(releaseDispatchClaim(target.conversationId, claimed.claim)),
      ),
    );
  }

  function dispatchedLine(
    target: ConversationTarget,
    line: AwaitingLineWrite,
    dispatch: Effect.Effect<LineDispatched>,
  ): Write<AwaitingLineWritten> {
    return Effect.gen(function* () {
      const claimed = yield* waitingOutDispatchClaim(target.conversationId, (place) =>
        locked<LineClaimed, DispatchClaimHeld | ChatMessageRefused>(
          target,
          (context) => claimLine(context, line, place),
          () => Result.fail(NO_CONVERSATION),
        ),
      ).pipe(
        Effect.catchTag("DispatchClaimHeld", () =>
          Effect.succeed<LineClaimed>(Result.fail(CONVERSATION_BUSY)),
        ),
        Effect.catchTag("ChatMessageRefused", ({ chat }) =>
          Effect.succeed<LineClaimed>(
            Result.fail({ refusal: STORE_WRITE_REFUSAL.CHAT_REFUSED, chat }),
          ),
        ),
      );

      if (Result.isFailure(claimed)) return Result.fail(claimed.failure);
      const written = claimed.success;

      if (!("claim" in written)) return Result.succeed(Option.some(written));

      const answer = Result.succeed(
        Option.some({ id: written.id, effect: STORE_WRITE_EFFECT.WRITTEN, txid: written.txid }),
      );

      if (written.waitsOnDevice) {
        yield* recordedLine(target, written, true);

        return answer;
      }

      const dispatched = yield* handedOver(
        target,
        written.queuedTurnId,
        dispatchedWithinDeadline(dispatch, target.conversationId),
      ).pipe(
        Effect.tapCause(() =>
          Effect.ignore(releaseDispatchClaim(target.conversationId, written.claim)),
        ),
      );

      if (dispatched === LINE_WAITS_ON_DEVICE) {
        const waits = yield* heldForDevice(target, written);
        yield* recordedLine(target, written, waits);

        return waits ? answer : Result.succeed(Option.none());
      }

      if (dispatched === LINE_GATHERS) {
        yield* recordedLine(target, written, true);

        return answer;
      }

      const refusal = refusalKept(dispatched, written);

      const kept =
        refusal !== undefined &&
        (yield* refusedTurnEnded(target, refusal.turnId, refusal.line).pipe(
          Effect.tapCause(() =>
            Effect.ignore(releaseDispatchClaim(target.conversationId, written.claim)),
          ),
        ));

      yield* recordedLine(target, written, dispatched === true || kept);

      if (dispatched !== true) return Result.succeed(Option.none());

      if (written.queuedTurnId !== undefined) {
        yield* queuedAfterCommit([{ ...target, turnId: written.queuedTurnId }]);
      }

      return answer;
    });
  }

  function resentLines(
    target: ConversationTarget,
    dispatch: (line: LostLine) => Effect.Effect<LineResent>,
    cutOff: string | undefined,
  ): Write<LostLinesResent> {
    return Effect.gen(function* () {
      const lines = yield* cutOff === undefined
        ? findLostLines(target)
        : findCutOffLines({ ...target, turnId: cutOff });

      const taken: string[] = [];

      for (const line of lines) {
        const claimed = yield* waitingOutDispatchClaim(target.conversationId, (place) =>
          locked<ResendClaimed, DispatchClaimHeld>(
            target,
            (context) => claimResend(context, line.id, place),
            () => Result.fail(NO_CONVERSATION),
          ),
        ).pipe(
          Effect.catchTag("DispatchClaimHeld", () =>
            Effect.succeed<ResendClaimed>(Result.fail(CONVERSATION_BUSY)),
          ),
        );

        if (Result.isFailure(claimed)) return Result.fail(claimed.failure);

        if (Option.isNone(claimed.success)) continue;
        const held = claimed.success.value;

        const sent = held.waitsOnDevice
          ? true
          : yield* handedOver(
              target,
              held.queuedTurnId,
              dispatchedWithinDeadline(dispatch(line), target.conversationId),
            ).pipe(
              Effect.tapCause(() =>
                Effect.ignore(releaseDispatchClaim(target.conversationId, held.claim)),
              ),
            );

        const waits = sent === LINE_WAITS_ON_DEVICE && (yield* heldForDevice(target, held));
        const went = sent === true || waits;
        yield* recordedResend(target, line.id, held, went);

        if (!went) return Result.succeed({ taken, stopped: true });

        if (held.queuedTurnId !== undefined && !waits) {
          yield* queuedAfterCommit([{ ...target, turnId: held.queuedTurnId }]);
        }

        taken.push(line.clientId);
      }

      return Result.succeed({ taken, stopped: false });
    });
  }

  function lockedWrite<A, E>(
    target: ConversationTarget,
    row: Option.Option<Pick<WriterContext, "kind" | "switchPending">>,
    after: AfterCommit,
    write: (context: WriterContext) => Effect.Effect<A, StoreFailure | E, DatabaseServices>,
    absent: () => A,
  ): Effect.Effect<A, StoreFailure | E, DatabaseServices> {
    return Effect.gen(function* () {
      if (Option.isNone(row)) return absent();
      const context = yield* contextOf(target, row.value, after);
      const written = yield* write(context);
      yield* landJournals(context);

      return written;
    });
  }

  function underConversation<A, E>(
    target: ConversationTarget,
    write: (context: WriterContext) => Write<Result.Result<A, E>>,
  ): Write<Result.Result<A, E | typeof NO_CONVERSATION>> {
    return locked<Result.Result<A, E | typeof NO_CONVERSATION>>(target, write, () =>
      Result.fail(NO_CONVERSATION),
    );
  }

  const writer: StoreWriter = {
    consume: (target, event) =>
      locked<StoreWriteResult>(
        target,
        (context) => consume(context, event),
        () => Result.fail(NO_CONVERSATION),
      ),
    consumeAll: (target, events) =>
      locked<readonly StoreWriteResult[]>(
        target,
        (context) => Effect.forEach(events, (event) => consume(context, event)),
        () => events.map(() => Result.fail(NO_CONVERSATION)),
      ),
    enqueueTurn: (target, enqueue) =>
      underConversation(target, (context) => enqueueTurn(context, enqueue)),
    requestTurnCancel: (target, cancel) =>
      underConversation(target, (context) => requestTurnCancel(context, cancel)),
    writeAwaitingLine: (target, line, dispatch) =>
      Effect.uninterruptible(dispatchedLine(target, line, dispatch)),
    takeAwaitingLine: (target, take) =>
      underConversation(target, (context) => takeAwaitingLine(context, take)),
    noteTurn: (target, note) => underConversation(target, (context) => noteTurn(context, note)),
    recordVoiceLine: (target, line) =>
      underConversation(target, (context) => recordVoiceLine(context, line)),
    resendLostLines: (target, dispatch, cutOff) =>
      Effect.uninterruptible(resentLines(target, dispatch, cutOff)),
    requeueLine: (target, lineId) =>
      underConversation(target, (context) => requeueLine(context, lineId)),
    carryTurn: (target, carry) =>
      underConversation(target, (context) =>
        Effect.map(carryTurn(context.target, { ...carry, at: context.now }), Result.succeed),
      ),
    holdTurn: (target, hold) =>
      underConversation(target, (context) =>
        Effect.map(
          heldPausing(
            context,
            hold.onCap === true ? TURN_PAUSE.USAGE_CAP : TURN_PAUSE.PLAN_LIMIT,
            Effect.map(holdTurn(context.target, hold), (held) => (held ? [hold.turnId] : [])),
          ),
          (held) => Result.succeed(held.length > 0),
        ),
      ),
    holdQueuedTurns: (target, until, pickupWithinMs, onCap) =>
      underConversation(target, (context) =>
        Effect.map(
          heldPausing(
            context,
            onCap === true ? TURN_PAUSE.USAGE_CAP : TURN_PAUSE.PLAN_LIMIT,
            holdQueuedTurns(context.target, until, pickupWithinMs, onCap),
          ),
          Result.succeed,
        ),
      ),
    holdQueuedTurnsForDevice: (target) =>
      underConversation(target, (context) =>
        Effect.map(
          heldPausing(
            context,
            TURN_PAUSE.DEVICE_OFFLINE,
            holdQueuedTurnsForDevice(context.target, context.now),
          ),
          Result.succeed,
        ),
      ),
    releaseTurnFromDevice: (target, turnId) =>
      underConversation(target, (context) =>
        Effect.map(releaseTurnFromDevice(context.target, turnId, context.now), Result.succeed),
      ),
    pushQueuedPickup: (target, withinMs) =>
      underConversation(target, (context) =>
        Effect.map(
          pushQueuedPickup(context.target, new Date(context.now.getTime() + withinMs)),
          Result.succeed,
        ),
      ),
    markSessionCleared: (target) =>
      underConversation(target, (context) =>
        Effect.map(
          noticeMessage(context, {
            type: SESSION_CLEARED_PART,
            data: { at: context.now.getTime() },
          }),
          Result.succeed,
        ),
      ),
    markFolderFallback: (target, notice) =>
      underConversation(target, (context) =>
        Effect.map(
          noticeMessage(context, { type: FOLDER_FALLBACK_PART, data: notice }),
          Result.succeed,
        ),
      ),
  };

  return Effect.flatMap(toolsRefusingUnknownOutcome(tools), (refusing) =>
    refusing.length === 0
      ? Effect.succeed(writer)
      : Effect.die(
          new Error(
            `the output schema of ${refusing.join(", ")} does not admit the unknown outcome's envelope`,
          ),
        ),
  );
}
