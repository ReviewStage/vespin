import { AGENT_PART, type AgentPart } from "@repo/features/agent-parts";
import { TURN_ROW } from "@repo/features/turn-rows";
import { TOOL_PART_STATE } from "@repo/wire/ui-messages";
import { expect, test, vi } from "vitest";
import { type ApprovalView, showWaitingCall } from "./agent-approvals.js";
import { PIECE_ROWS, pieceHoldsCall, pieceKey, turnPieces } from "./turn-pieces.js";

function call(callId: string): AgentPart {
  return {
    kind: AGENT_PART.TOOL,
    tool: "bash",
    callId,
    state: TOOL_PART_STATE.INPUT_AVAILABLE,
    input: {},
    output: undefined,
    errorText: undefined,
  };
}

function asking(toolUseId: string): ApprovalView {
  return {
    approval: {
      id: toolUseId,
      toolUseId,
      toolName: "Bash",
      title: "Run it",
      input: {},
      askedAt: 1,
    },
    answering: undefined,
    settled: undefined,
    error: undefined,
    onAnswer: () => undefined,
  };
}

test("a waiting call scrolled out of a long turn is brought in by its own row, and a call no row holds by the last", () => {
  const rows = Array.from({ length: PIECE_ROWS * 4 }, (_, at) => ({
    kind: TURN_ROW.BLOCK,
    key: `row-${at}`,
    block: call(`call-${at}`),
  }));

  const pieces = turnPieces([{ rows }]);
  const keys = pieces.map((_, at) => pieceKey("turn", at));
  const bringIn = vi.fn(() => true);

  const handle = {
    bringIn,
    keys: () => keys,
    rowElement: () => undefined,
    blockElement: () => undefined,
    drawnKeys: () => [],
    scrollToEnd: () => undefined,
    scrollBy: () => undefined,
    placeAt: () => undefined,
  };

  const show = (callId: string) =>
    showWaitingCall({
      asks: [asking(callId)],
      log: null,
      rows: handle,
      rowOf: (id) => keys[pieces.findIndex((piece) => pieceHoldsCall(piece, id))],
    });

  show(`call-${PIECE_ROWS + 1}`);
  expect(bringIn).toHaveBeenLastCalledWith(keys[1], expect.any(Function));

  show("call-of-a-subagent");
  expect(bringIn).toHaveBeenLastCalledWith(keys.at(-1), expect.any(Function));
});
