import type { DatabaseServices } from "@repo/database/core/query";
import { readWorkingBoard, writeWorkingBoard } from "@repo/database/models/agent-working-boards";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { PROVIDER_CREDENTIAL_PATTERNS } from "@repo/features/credential-shape";
import type { WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import { ACTION_RESULT_STATUS, type UnparsedWireValue } from "../core.js";
import {
  type AgentReadCall,
  agentToolRejected,
  callerAgent,
  orStoreRefusal,
} from "./agent-tools.js";

export const WORKING_BOARD_MAX_BYTES = 4096;

const BOARD_REFUSAL = {
  NOT_MANAGER: "Not run: only a manager keeps a working board.",
  UNREADABLE_READ: `Not read: ${AGENT_TOOL.READ_WORKING_BOARD} takes no input.`,
  CREDENTIAL:
    "Not saved: it looks like it holds a credential. Send the board again without any key, token, or " +
    "password; the board saved before still stands.",
  UNREADABLE_UPDATE: "Not saved: give body as the whole board in Markdown.",
} as const;

const READ_INPUT = Schema.Struct({});

const UPDATE_INPUT = Schema.Struct({
  body: describeWire(
    Schema.String,
    `The whole board in Markdown, at most ${WORKING_BOARD_MAX_BYTES} bytes of UTF-8; empty to clear it.`,
  ),
});

const readRead = Schema.decodeUnknownResult(READ_INPUT);
const readUpdate = Schema.decodeUnknownResult(UPDATE_INPUT);

export const READ_WORKING_BOARD_TOOL = {
  name: AGENT_TOOL.READ_WORKING_BOARD,
  description:
    "Read your working board: the Markdown you last saved with " +
    `${AGENT_TOOL.UPDATE_WORKING_BOARD}, and when. An empty body with a null updatedAt means you ` +
    "have saved none.",
  inputSchema: READ_INPUT,
} as const;

export const UPDATE_WORKING_BOARD_TOOL = {
  name: AGENT_TOOL.UPDATE_WORKING_BOARD,
  description:
    "Replace your working board, the Markdown notes on what you are tracking right now: work in " +
    "flight, who has it, what it waits on, and what you do next. Each call overwrites the whole " +
    `board, so send all of it; over ${WORKING_BOARD_MAX_BYTES} bytes is refused and the saved board ` +
    `stands. Keep a settled fact other agents need with ${AGENT_TOOL.SAVE_MEMORY} instead, and never ` +
    "put a credential here.",
  inputSchema: UPDATE_INPUT,
} as const;

function boardKeeper(call: AgentReadCall) {
  const agent = callerAgent(call.caller);

  return agent?.kind === AGENT_KIND.MANAGER
    ? { userId: agent.userId, agentId: agent.id }
    : undefined;
}

export function runReadWorkingBoard(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const manager = boardKeeper(call);

  if (manager === undefined) return Effect.succeed(agentToolRejected(BOARD_REFUSAL.NOT_MANAGER));

  if (Result.isFailure(readRead(input ?? {}))) {
    return Effect.succeed(agentToolRejected(BOARD_REFUSAL.UNREADABLE_READ));
  }

  return orStoreRefusal(
    Effect.map(
      readWorkingBoard(manager),
      Option.match({
        onNone: () => ({ status: ACTION_RESULT_STATUS.ACCEPTED, body: "", updatedAt: null }),
        onSome: ({ body, updatedAt }) => ({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          body,
          updatedAt: updatedAt.toISOString(),
        }),
      }),
    ),
  );
}

export function runUpdateWorkingBoard(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const manager = boardKeeper(call);

  if (manager === undefined) return Effect.succeed(agentToolRejected(BOARD_REFUSAL.NOT_MANAGER));
  const asked = readUpdate(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(BOARD_REFUSAL.UNREADABLE_UPDATE));
  }

  const { body } = asked.success;
  const bytes = Buffer.byteLength(body, "utf8");

  if (bytes > WORKING_BOARD_MAX_BYTES) {
    return Effect.succeed(
      agentToolRejected(
        `Not saved: the board is ${bytes} bytes, over the ${WORKING_BOARD_MAX_BYTES} it may hold. ` +
          "Shorten it and send it again; the board saved before still stands.",
      ),
    );
  }

  if (PROVIDER_CREDENTIAL_PATTERNS.some((pattern) => pattern.test(body))) {
    return Effect.succeed(agentToolRejected(BOARD_REFUSAL.CREDENTIAL));
  }

  return orStoreRefusal(
    Effect.map(
      writeWorkingBoard({ ...manager, body }),
      Option.match({
        onNone: () => agentToolRejected(BOARD_REFUSAL.NOT_MANAGER),
        onSome: ({ updatedAt }) => ({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          updatedAt: updatedAt.toISOString(),
        }),
      }),
    ),
  );
}
