import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { readWorkingBoard, writeWorkingBoard } from "@repo/database/models/agent-working-boards";
import { agentTable, agentWorkingBoard } from "@repo/database/schemas";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openAgentOnOwnTask,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { AGENT_CALLER, type AgentReadCall } from "./agent-tools.js";
import { offers } from "./tool-catalog/catalog.js";
import { TOOL_GATE } from "./tool-catalog/gates.js";
import {
  runReadWorkingBoard,
  runUpdateWorkingBoard,
  WORKING_BOARD_MAX_BYTES,
} from "./working-board-tools.js";

const EMPTY = { status: ACTION_RESULT_STATUS.ACCEPTED, body: "", updatedAt: null };

const callAs = (userId: string, agentId: string) =>
  Effect.map(
    readAgent(userId, agentId),
    (agent): AgentReadCall => ({
      caller: { kind: AGENT_CALLER.AGENT, agent: Option.getOrThrow(agent) },
    }),
  );

const openManager = Effect.gen(function* () {
  const userId = yield* openAccount;
  const workspaceId = yield* openWorkspace(userId);
  const { id: agentId } = yield* openManagerAgent(userId, workspaceId);

  return { userId, workspaceId, agentId, call: yield* callAs(userId, agentId) };
});

it.layer(getTestDB())("a manager's working board", (it) => {
  it.effect("reads empty before the first write, then as the last write left it", () =>
    Effect.gen(function* () {
      const { call } = yield* openManager;

      expect(yield* runReadWorkingBoard(call, {})).toEqual(EMPTY);

      yield* runUpdateWorkingBoard(call, { body: "- Invitations: waiting on review" });
      const saved = yield* runUpdateWorkingBoard(call, { body: "- Invitations: merged" });

      expect(saved.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
      expect(yield* runReadWorkingBoard(call, {})).toEqual({
        ...saved,
        body: "- Invitations: merged",
      });
    }),
  );

  it.effect(
    "takes 4 KB counted in bytes, and refuses more with the saved board left standing",
    () =>
      Effect.gen(function* () {
        const { call } = yield* openManager;
        const full = "é".repeat(WORKING_BOARD_MAX_BYTES / 2);

        expect((yield* runUpdateWorkingBoard(call, { body: full })).status).toBe(
          ACTION_RESULT_STATUS.ACCEPTED,
        );

        const refused = yield* runUpdateWorkingBoard(call, { body: `${full}.` });

        expect(refused.status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(refused.reason).toContain(`${WORKING_BOARD_MAX_BYTES + 1} bytes`);
        expect((yield* runReadWorkingBoard(call, {})).body).toBe(full);
      }),
  );

  it.effect("refuses a credential without repeating it, with the saved board left standing", () =>
    Effect.gen(function* () {
      const { call } = yield* openManager;
      const token = `ghp_${"a1B2".repeat(9)}`;

      const board =
        "- Token: waiting on [@Ada](https://vespin.dev/acme/person/aB3dE6gH9jK2mN5pQ8sT1vW4yZ7bC0eF)";

      yield* runUpdateWorkingBoard(call, { body: board });

      const refused = yield* runUpdateWorkingBoard(call, { body: `- Deploy with ${token}` });

      expect(refused.status).toBe(ACTION_RESULT_STATUS.REJECTED);
      expect(refused.reason).not.toContain(token);
      expect((yield* runReadWorkingBoard(call, {})).body).toBe(board);
    }),
  );

  it.effect("goes with its manager when the manager is deleted", () =>
    Effect.gen(function* () {
      const { call, agentId } = yield* openManager;
      yield* runUpdateWorkingBoard(call, { body: "- Seat limits" });

      const stored = Database.use((db) =>
        db.select().from(agentWorkingBoard).where(eq(agentWorkingBoard.agentId, agentId)),
      );

      expect(yield* stored).toHaveLength(1);
      yield* Database.use((db) => db.delete(agentTable).where(eq(agentTable.id, agentId)));
      expect(yield* stored).toEqual([]);
    }),
  );

  it.effect("is neither read nor changed by another manager, a coding agent, or another user", () =>
    Effect.gen(function* () {
      const { userId, workspaceId, agentId, call } = yield* openManager;
      yield* runUpdateWorkingBoard(call, { body: "- Mine" });

      const { id: siblingId } = yield* openManagerAgent(userId, workspaceId);
      const sibling = yield* callAs(userId, siblingId);
      expect(yield* runReadWorkingBoard(sibling, {})).toEqual(EMPTY);
      yield* runUpdateWorkingBoard(sibling, { body: "- Theirs" });

      const coderId = yield* openAgentOnOwnTask(userId, workspaceId);
      const coder = yield* callAs(userId, coderId);

      for (const refused of [
        yield* runReadWorkingBoard(coder, {}),
        yield* runUpdateWorkingBoard(coder, { body: "- Coder" }),
      ]) {
        expect(refused.status).toBe(ACTION_RESULT_STATUS.REJECTED);
      }

      const teammate = yield* openAccount;
      yield* joinWorkspace(workspaceId, teammate);

      for (const other of [teammate, yield* openAccount]) {
        expect(Option.isNone(yield* readWorkingBoard({ userId: other, agentId }))).toBe(true);
        expect(
          Option.isNone(yield* writeWorkingBoard({ userId: other, agentId, body: "- Taken" })),
        ).toBe(true);
      }

      expect((yield* runReadWorkingBoard(call, {})).body).toBe("- Mine");
    }),
  );
});

it("is offered to managers alone", () => {
  const manager = { agent: Option.none(), open: new Set([TOOL_GATE.MANAGER]) };
  const coder = { agent: Option.none(), open: new Set<never>() };

  for (const tool of [AGENT_TOOL.READ_WORKING_BOARD, AGENT_TOOL.UPDATE_WORKING_BOARD]) {
    expect(offers(manager, tool)).toBe(true);
    expect(offers(coder, tool)).toBe(false);
  }
});
