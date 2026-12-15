import { createHash } from "node:crypto";
import { TOPIC } from "@repo/database/sync/notification";
import { agentAtWork } from "@repo/features/agent-status";
import { INBOX_STATUS, inboxWaitsOn, openAskOf } from "@repo/features/inbox-wire";
import { Clock, Duration, Effect, Option } from "effect";
import {
  AGENT_TOOL_REFUSAL,
  type AgentReadCall,
  agentToolRejected,
  agentWaitStandingOf,
  callerUserId,
  orStoreRefusal,
} from "../agents/agent-tools.js";
import { threadLineOf } from "../agents/coder-host/inbox.js";
import { ACTION_RESULT_STATUS, type WireRecord } from "../core.js";
import { heldUntil } from "../http/held-read.js";
import { memberAgentInboxItems } from "../inbox/inbox-store.js";

export const AGENT_WAIT = {
  HOLD_SECONDS: 240,
  POLL: Duration.seconds(2),
  PART_CHARS: 16,
} as const;

export const AGENT_WAIT_OUTCOME = {
  ENDED: "ended",
  ASKED: "asked",
  STILL_WORKING: "still_working",
} as const;

type AgentWaitOutcome = (typeof AGENT_WAIT_OUTCOME)[keyof typeof AGENT_WAIT_OUTCOME];

const CURSOR_SEPARATOR = ".";

interface WaitAsk {
  readonly askId: string;
  readonly line: WireRecord;
}

const digest = (parts: readonly unknown[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, AGENT_WAIT.PART_CHARS);

const snapshotOf = (call: AgentReadCall, agentId: string) =>
  Effect.gen(function* () {
    const found = yield* agentWaitStandingOf(call.caller, agentId);

    if (Option.isNone(found)) return Option.none();
    const userId = callerUserId(call.caller);
    const { reading, newestMessageId, conversationId } = found.value;
    const items = yield* memberAgentInboxItems(userId, agentId);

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
            ...threadLineOf(asking.message, "agent"),
          },
        },
      ];
    });

    const turn = digest([reading.status, reading.failureReason ?? null, newestMessageId]);
    const asked = digest(asks.map((ask) => ask.askId).toSorted());

    return Option.some({
      reading,
      conversationId,
      asks,
      turn,
      asked,
      atWork: agentAtWork(reading.status),
    });
  });

type Snapshot = Option.Option.Value<Effect.Success<ReturnType<typeof snapshotOf>>>;

interface Since {
  readonly turn?: string;
  readonly asked?: string;
}

function sinceOf(cursor: string | undefined): Since {
  if (cursor === undefined) return {};
  const [turn, asked] = cursor.split(CURSOR_SEPARATOR);

  return { turn: turn ?? "", asked: asked ?? "" };
}

function outcomeOf(snapshot: Snapshot, since: Since): AgentWaitOutcome | undefined {
  if (snapshot.asks.length > 0 && snapshot.asked !== since.asked) return AGENT_WAIT_OUTCOME.ASKED;

  if (!snapshot.atWork && snapshot.turn !== since.turn) return AGENT_WAIT_OUTCOME.ENDED;

  return undefined;
}

function cursorOf(snapshot: Pick<Snapshot, "turn" | "asked">): string {
  return `${snapshot.turn}${CURSOR_SEPARATOR}${snapshot.asked}`;
}

export const FRESH_AGENT_CURSOR = cursorOf({ turn: "", asked: digest([]) });

export const waitCursorBefore = (call: AgentReadCall, agentId: string) =>
  Effect.map(snapshotOf(call, agentId), Option.map(cursorOf));

function answerOf(snapshot: Snapshot, outcome: AgentWaitOutcome, waited: number): WireRecord {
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
    asks: snapshot.asks.map((ask) => ask.line),
    cursor: cursorOf(snapshot),
    waitedSeconds: Math.round(waited / 1000),
  };
}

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

      if (now !== undefined) return answerOf(first.value, now, 0);

      const held = yield* heldUntil(
        look,
        (read) => Option.isNone(read) || outcomeOf(read.value, since) !== undefined,
        [
          [TOPIC.AGENT, asked.agentId],
          [TOPIC.CONVERSATION, first.value.conversationId],
        ],
        AGENT_WAIT.POLL,
        Duration.seconds(AGENT_WAIT.HOLD_SECONDS),
      );

      const last = Option.isSome(held) ? held.value.read : yield* look;
      const waited = (yield* Clock.currentTimeMillis) - startedAt;

      if (Option.isNone(last)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_AGENT);

      return answerOf(
        last.value,
        outcomeOf(last.value, since) ?? AGENT_WAIT_OUTCOME.STILL_WORKING,
        waited,
      );
    }),
  );
}
