import type { DatabaseServices, MessagesUnreadable, StoreFailure } from "@repo/database/core/query";
import { type Agent, type LineSent, lineSendersOf } from "@repo/database/models/agent-store";
import {
  forkTurnsSettledSince,
  listTurnMessages,
  listTurnOpeners,
  openForkTurnsOf,
  readRecords,
  type SettledForkTurn,
  type StoredMessageRecord,
  settledForkTurnsOf,
} from "@repo/database/models/message-reads";
import { ACTION_RESULT_STATUS, cutText, TURN_STATUS, UNKNOWN_ACTION_STATUS } from "@repo/wire";
import { storedToolName, TOOL_PART_STATE } from "@repo/wire/ui-messages";
import { isTextUIPart } from "ai";
import { Array as Arr, Effect, Option, Schema } from "effect";
import {
  isStoredToolPart,
  MESSAGE_ROLE,
  type StoredToolPart,
  type UnparsedWireValue,
} from "../../core.js";
import { lineWords, senderName, wordsOf } from "./replay.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const MAX_FAILURE_CHARS = 300;

const MAX_ANSWERING_CHARS = 200;

const EXCHANGE_WORDS = {
  FINISHED: "You finished this in another thread. It is handled: do not answer it again.",
  CUT_OFF:
    "You were cut off in another thread before you finished this. Check what went through before you go on with it.",
  ANSWERING:
    "You are answering these in other threads right now, each in a session of its own. Leave each to its thread:",
  NO_ANSWER: "no result yet, and may have gone through",
} as const;

export interface ForkExchange {
  readonly turnId: string;
  readonly text: string;
}

const decodeUndone = Schema.decodeUnknownOption(
  Schema.Struct({
    status: Schema.Literals([
      ACTION_RESULT_STATUS.REJECTED,
      ACTION_RESULT_STATUS.UNSUPPORTED,
      UNKNOWN_ACTION_STATUS,
    ]),
    reason: Schema.String,
  }),
);

function outcomeOf(part: StoredToolPart): string {
  switch (part.state) {
    case TOOL_PART_STATE.OUTPUT_AVAILABLE:
      return Option.match(decodeUndone(part.output), {
        onNone: () => "",
        onSome: ({ status, reason }) => ` (${status}: ${cutText(reason, MAX_FAILURE_CHARS)})`,
      });
    case TOOL_PART_STATE.OUTPUT_ERROR:
      return ` (failed: ${cutText(part.errorText, MAX_FAILURE_CHARS)})`;
    default:
      return ` (${EXCHANGE_WORDS.NO_ANSWER})`;
  }
}

function callLine(part: StoredToolPart): string {
  // SAFETY: a stored part's input is the JSON the row carried, and it is only said, never read into.
  const input = wordsOf(part.input as UnparsedWireValue);

  return `[${storedToolName(part)}] ${input}${outcomeOf(part)}`;
}

function recordLines(record: StoredMessageRecord, sent: LineSent | undefined): readonly string[] {
  const { parts, role } = record.message;

  if (role === MESSAGE_ROLE.USER) {
    const words = lineWords(parts);

    return words === "" ? [] : [`${senderName(sent)}: ${words}`];
  }

  return parts.flatMap((part) => {
    if (isTextUIPart(part)) return part.text.trim() === "" ? [] : [`You: ${part.text.trim()}`];

    return isStoredToolPart(part) ? [callLine(part)] : [];
  });
}

function exchangeText(
  turn: SettledForkTurn,
  records: readonly StoredMessageRecord[],
  senders: ReadonlyMap<string, LineSent>,
): string {
  const outcome =
    turn.status === TURN_STATUS.SETTLED ? EXCHANGE_WORDS.FINISHED : EXCHANGE_WORDS.CUT_OFF;

  return [
    `<other_thread about="${turn.forkKey}">`,
    outcome,
    ...records.flatMap((record) => recordLines(record, senders.get(record.id))),
    "</other_thread>",
  ].join("\n\n");
}

type ExchangeRead<Read> = Effect.Effect<Read, StoreFailure | MessagesUnreadable, DatabaseServices>;

const exchangesIn = (
  userId: string,
  settled: readonly SettledForkTurn[],
): ExchangeRead<readonly ForkExchange[]> =>
  Effect.gen(function* () {
    const records = yield* Effect.flatMap(
      listTurnMessages({ userId, turnIds: settled.map((turn) => turn.id) }, CODER_TOOL_SET),
      readRecords,
    );

    const ofTurn = Arr.groupBy(records, (record) => record.turnId ?? "");
    const ofConversation = Arr.groupBy(records, (record) => record.conversationId);

    const senders = yield* Effect.forEach(
      Object.entries(ofConversation),
      ([conversationId, lines]) =>
        lineSendersOf(
          { userId, conversationId },
          lines.map((line) => line.id),
        ),
      { concurrency: "unbounded" },
    );

    const senderOfLine = new Map(senders.flatMap((read) => [...read]));

    return settled.map((turn) => ({
      turnId: turn.id,
      text: exchangeText(turn, ofTurn[turn.id] ?? [], senderOfLine),
    }));
  });

export const forkExchangesOf = (
  manager: Pick<Agent, "id" | "userId">,
  except: readonly string[],
): ExchangeRead<readonly ForkExchange[]> =>
  Effect.flatMap(settledForkTurnsOf(manager, except), (settled) =>
    exchangesIn(manager.userId, settled),
  );

export const forkExchangesSince = (
  manager: Pick<Agent, "id" | "userId">,
  heard: { readonly conversationId: string; readonly until: Date },
): ExchangeRead<{ readonly until: Date; readonly exchanges: readonly ForkExchange[] }> =>
  Effect.gen(function* () {
    const settled = yield* forkTurnsSettledSince(manager, heard);

    const settledTimes = settled.map((turn) => turn.settledAt?.getTime() ?? 0);

    return {
      until: new Date(Math.max(heard.until.getTime(), ...settledTimes)),
      exchanges: yield* exchangesIn(manager.userId, settled),
    };
  });

export const threadsAnswering = (
  manager: Pick<Agent, "id" | "userId">,
  besides: string,
): ExchangeRead<string | undefined> =>
  Effect.gen(function* () {
    const open = yield* openForkTurnsOf(manager, besides);

    if (open.length === 0) return undefined;

    const openers = yield* Effect.forEach(
      open,
      ({ id, conversationId }) =>
        Effect.flatMap(
          listTurnOpeners(manager.userId, conversationId, CODER_TOOL_SET, [id]),
          readRecords,
        ),
      { concurrency: "unbounded" },
    );

    const asked = new Map(
      openers.flat().map(({ turnId, message }) => [turnId, lineWords(message.parts)]),
    );

    const lines = open.map(({ id, forkKey }) => {
      const words = cutText(asked.get(id) ?? "", MAX_ANSWERING_CHARS);

      return words === "" ? `- ${forkKey}` : `- ${forkKey}: ${JSON.stringify(words)}`;
    });

    return [EXCHANGE_WORDS.ANSWERING, ...lines].join("\n");
  });
