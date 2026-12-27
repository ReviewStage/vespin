import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import type { InboxReadAsk } from "@repo/features/inbox-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import type { WireRecord } from "@repo/wire";
import { Clock, Effect, Result, Schema } from "effect";
import { ACTION_RESULT_STATUS, type UnparsedWireValue } from "../../core.js";
import { memberOpenAsks, type OpenAskRow } from "../../inbox/inbox-store.js";
import {
  type AgentReadCall,
  agentToolRejected,
  callerAgent,
  orStoreRefusal,
} from "../agent-tools.js";

const MINUTE_MILLIS = 60_000;

const LIST_REFUSAL = {
  NOT_CHIEF: "Not run: only a member's Chief of Staff lists that member's open asks.",
  UNREADABLE: `Not listed: ${AGENT_TOOL.LIST_OPEN_ASKS} takes no input.`,
} as const;

const LIST_OPEN_ASKS_INPUT = Schema.Struct({});

export const LIST_OPEN_ASKS_TOOL = {
  name: AGENT_TOOL.LIST_OPEN_ASKS,
  description:
    "List your member's open Inbox items in this workspace, oldest first: " +
    "each with its itemId, title, task, the agent that asked, when it was posted and how many minutes ago, " +
    "the open ask's options, steps, or fields, whom it waits on where that is someone else, " +
    "the tasks its task blocks, and the asking agent's pull requests.",
  inputSchema: LIST_OPEN_ASKS_INPUT,
} as const;

const readList = Schema.decodeUnknownResult(LIST_OPEN_ASKS_INPUT);

function askWords(ask: InboxReadAsk): WireRecord {
  if ("options" in ask) {
    return {
      type: ask.type,
      options: ask.options.map((option) => option.label),
      ...(ask.multiple === true ? { multiple: true } : undefined),
    };
  }

  if ("steps" in ask) return { type: ask.type, steps: ask.steps };

  if ("fields" in ask && ask.fields !== undefined) {
    return { type: ask.type, fields: ask.fields.map((field) => field.label) };
  }

  if ("card" in ask) return { type: ask.type, title: ask.title };

  return { type: ask.type };
}

function openAskLine(row: OpenAskRow, memberId: string, now: number): WireRecord {
  const { ask, pullRequests, blocks } = row;

  return {
    itemId: row.id,
    title: row.title,
    ...(row.taskId === null
      ? undefined
      : { task: { taskId: row.taskId, name: row.taskName ?? "" } }),
    agent: { agentId: row.agentId, name: row.agentName },
    postedAt: row.postedAt.toISOString(),
    minutesOpen: Math.max(0, Math.floor((now - row.postedAt.getTime()) / MINUTE_MILLIS)),
    ...(ask === null ? undefined : { ask: askWords(ask) }),
    ...(row.waitsOn === memberId
      ? undefined
      : { waitsOn: { userId: row.waitsOn, name: row.waitsOnName ?? "a former member" } }),
    ...(blocks.length === 0 ? undefined : { blocks }),
    ...(pullRequests.length === 0
      ? undefined
      : {
          pullRequests: pullRequests.map(({ title, ...pullRequest }) => ({
            ...pullRequest,
            ...(title === null ? undefined : { title }),
          })),
        }),
  };
}

interface ChiefOfStaff {
  readonly memberId: string;
  readonly workspaceId: string;
}

function chiefOf(call: AgentReadCall): ChiefOfStaff | undefined {
  const agent = callerAgent(call.caller);

  if (agent === undefined || !isChiefOfStaff(agent)) return undefined;

  return { memberId: agent.userId, workspaceId: agent.organizationId };
}

export function runListOpenAsks(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const chief = chiefOf(call);

  if (chief === undefined) return Effect.succeed(agentToolRejected(LIST_REFUSAL.NOT_CHIEF));

  if (Result.isFailure(readList(input ?? {}))) {
    return Effect.succeed(agentToolRejected(LIST_REFUSAL.UNREADABLE));
  }

  return orStoreRefusal(
    Effect.gen(function* () {
      const [rows, now] = yield* Effect.all([
        memberOpenAsks(yield* memberDb(chief.memberId), chief.workspaceId),
        Clock.currentTimeMillis,
      ]);

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        items: rows.map((row) => openAskLine(row, chief.memberId, now)),
      };
    }),
  );
}
