import { createHash } from "node:crypto";
import { memberDb } from "@repo/database/core/scoped-db";
import { queryManagerChat } from "@repo/database/models/manager-chat-messages";
import { TOPIC } from "@repo/database/sync/notification";
import { agentAtWork } from "@repo/features/agent-status";
import { INBOX_ASK, INBOX_STATUS, inboxWaitsOn, openAskOf } from "@repo/features/inbox-wire";
import { Clock, Duration, Effect, Option } from "effect";
import {
  AGENT_TOOL_REFUSAL,
  type AgentReadCall,
  agentToolRejected,
  agentWaitStandingOf,
  callerUserId,
  cutOnLine,
  orStoreRefusal,
} from "../agents/agent-tools.js";
import { threadLineOf } from "../agents/coder-host/inbox.js";
import { ACTION_RESULT_STATUS, type WireRecord } from "../core.js";
import { heldUntil } from "../http/held-read.js";
import { memberAgentInboxItems } from "../inbox/inbox-store.js";

export const AGENT_WAIT = {
  HOLD_SECONDS: 50,
  POLL: Duration.seconds(2),
  PART_CHARS: 16,
  ASK_CHARS: 8,
  REPLY_CHARS: 16_000,
} as const;

export const AGENT_WAIT_OUTCOME = {
  ENDED: "ended",
  ASKED: "asked",
  STILL_WORKING: "still_working",
} as const;

type AgentWaitOutcome = (typeof AGENT_WAIT_OUTCOME)[keyof typeof AGENT_WAIT_OUTCOME];

const CURSOR_SEPARATOR = ".";

const ASK_SEPARATOR = "-";

interface WaitAsk {
  readonly askId: string;
  readonly line: WireRecord;
}

const digest = (parts: readonly unknown[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, AGENT_WAIT.PART_CHARS);

const askMark = (askId: string) => digest([askId]).slice(0, AGENT_WAIT.ASK_CHARS);

const snapshotOf = (call: AgentReadCall, agentId: string) =>
  Effect.gen(function* () {
    const found = yield* agentWaitStandingOf(call.caller, agentId);

    if (Option.isNone(found)) return Option.none();
    const userId = callerUserId(call.caller);
    const { reading, manager, turnId, newestMessageId, conversationId, edge } = found.value;
    const items = yield* memberAgentInboxItems(yield* memberDb(userId), agentId, INBOX_STATUS.OPEN);

    const asks = items.flatMap((item): WaitAsk[] => {
      if (item.status !== INBOX_STATUS.OPEN) return [];
      const asking = openAskOf(item.thread ?? []);

      if (asking === undefined) return [];
      const waitsOn = inboxWaitsOn(item);

      return [
        {
          askId: asking.message.id,
          line: {
            threadId: item.id,
            askId: asking.message.id,
            title: item.title,
            waitsOn: waitsOn?.name ?? null,
            waitsOnMember: waitsOn?.userId === userId,
            ...(asking.ask.type === INBOX_ASK.SETUP ? { answerInApp: true } : undefined),
            ...threadLineOf(asking.message, "agent"),
          },
        },
      ];
    });

    const turn = digest([reading.status, reading.failureReason ?? null, turnId, newestMessageId]);
    const marks = asks.map((ask) => askMark(ask.askId)).toSorted();

    return Option.some({
      reading,
      userId,
      manager,
      turnId,
      conversationId,
      asks,
      turn,
      marks,
      edge,
      atWork: agentAtWork(reading.status),
    });
  });

type Snapshot = Option.Option.Value<Effect.Success<ReturnType<typeof snapshotOf>>>;

interface Since {
  readonly turn?: string;
  readonly marks: ReadonlySet<string>;
}

function sinceOf(cursor: string | undefined): Since {
  if (cursor === undefined) return { marks: new Set() };
  const [turn, asked] = cursor.split(CURSOR_SEPARATOR);

  return { turn: turn ?? "", marks: new Set((asked ?? "").split(ASK_SEPARATOR)) };
}

function outcomeOf(snapshot: Snapshot, since: Since): AgentWaitOutcome | undefined {
  if (snapshot.marks.some((mark) => !since.marks.has(mark))) return AGENT_WAIT_OUTCOME.ASKED;

  if (!snapshot.atWork && snapshot.turn !== since.turn) return AGENT_WAIT_OUTCOME.ENDED;

  return undefined;
}

function cursorOf(snapshot: Pick<Snapshot, "turn" | "marks">): string {
  return `${snapshot.turn}${CURSOR_SEPARATOR}${snapshot.marks.join(ASK_SEPARATOR)}`;
}

export const FRESH_AGENT_CURSOR = cursorOf({ turn: "", marks: [] });

export const waitCursorBefore = (call: AgentReadCall, agentId: string) =>
  Effect.map(snapshotOf(call, agentId), Option.map(cursorOf));

const replyOf = (snapshot: Snapshot) =>
  Effect.gen(function* () {
    if (!snapshot.manager || snapshot.turnId === null) return undefined;

    const [said] = yield* queryManagerChat(yield* memberDb(snapshot.userId), snapshot.reading.id, {
      from: { manager: true },
      writtenIn: snapshot.turnId,
      limit: 1,
    });

    if (said === undefined) return undefined;
    const cut = cutOnLine(said.text, AGENT_WAIT.REPLY_CHARS);

    return {
      id: said.id,
      ...(said.threadRoot === null ? undefined : { threadRoot: said.threadRoot }),
      text: cut.text,
      ...(cut.leftOutChars === 0 ? undefined : { leftOutChars: cut.leftOutChars }),
      at: said.createdAt.toISOString(),
      ...(said.attachments.length === 0 ? undefined : { files: said.attachments.length }),
    };
  });

const answerOf = (snapshot: Snapshot, outcome: AgentWaitOutcome, waited: number) =>
  Effect.map(replyOf(snapshot), (reply): WireRecord => {
    const { reading } = snapshot;

    return {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      outcome,
      agent: {
        id: reading.id,
        title: reading.title,
        status: reading.status,
        ...(reading.failureReason === undefined
          ? undefined
          : { failureReason: reading.failureReason }),
        ...(reading.waiting === undefined ? undefined : { waiting: reading.waiting }),
        task: reading.task === null ? null : { ...reading.task },
      },
      latest: reading.activity,
      ...(reply === undefined ? undefined : { reply }),
      asks: snapshot.asks.map((ask) => ask.line),
      cursor: cursorOf(snapshot),
      waitedSeconds: Math.round(waited / 1000),
    };
  });

export function runWaitForAgent(
  call: AgentReadCall,
  asked: { readonly agentId: string; readonly cursor?: string | undefined },
) {
  const since = sinceOf(asked.cursor);
  const look = snapshotOf(call, asked.agentId);

  return orStoreRefusal(
    Effect.gen(function* () {
      const startedAt = yield* Clock.currentTimeMillis;
      const first = yield* look;

      if (Option.isNone(first)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_AGENT);
      const now = outcomeOf(first.value, since);

      if (now !== undefined) return yield* answerOf(first.value, now, 0);

      const held = yield* heldUntil(
        look,
        (read) => Option.isNone(read) || outcomeOf(read.value, since) !== undefined,
        [
          [TOPIC.AGENT, asked.agentId],
          [TOPIC.CONVERSATION, first.value.conversationId],
        ],
        AGENT_WAIT.POLL,
        Duration.seconds(AGENT_WAIT.HOLD_SECONDS),
        (read) => (Option.isSome(read) ? read.value.edge : undefined),
      );

      const last = Option.isSome(held) ? held.value.read : yield* look;
      const waited = (yield* Clock.currentTimeMillis) - startedAt;

      if (Option.isNone(last)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_AGENT);

      return yield* answerOf(
        last.value,
        outcomeOf(last.value, since) ?? AGENT_WAIT_OUTCOME.STILL_WORKING,
        waited,
      );
    }),
  );
}
