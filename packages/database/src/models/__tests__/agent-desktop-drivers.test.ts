import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import {
  desktopDriverOf,
  handBackDesktop,
  readVisibleDesktop,
  renewDesktopTakeover,
  takeOverDesktop,
} from "../agent-desktop-drivers.js";

const TAKEN = new Date("2026-12-11T18:00:00Z");

const after = (ms: number) => new Date(TAKEN.getTime() + ms);

const HOLD_MS = 60_000;

const openDesktop = Effect.gen(function* () {
  const owner = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
  const db = yield* Database;

  const [row] = yield* db
    .select({ conversationId: agentTable.conversationId })
    .from(agentTable)
    .where(eq(agentTable.id, agentId));

  if (row === undefined) return yield* Effect.die("the agent just written is gone");

  return { owner, agentId, conversationId: row.conversationId };
});

it.layer(getTestDB())("a desktop's driver", (it) => {
  it.effect("one member drives at a time until they hand it back or their hold lapses", () =>
    Effect.gen(function* () {
      const { conversationId } = yield* openDesktop;
      const first = yield* openAccount;
      const second = yield* openAccount;

      assert.equal(yield* takeOverDesktop(conversationId, first, after(HOLD_MS), TAKEN), true);
      assert.equal(yield* takeOverDesktop(conversationId, second, after(HOLD_MS), after(1)), false);
      assert.equal(yield* handBackDesktop(conversationId, second), false);
      assert.equal(
        yield* renewDesktopTakeover(conversationId, second, after(90_000), after(1)),
        false,
      );

      assert.equal(
        yield* renewDesktopTakeover(conversationId, first, after(90_000), after(30_000)),
        true,
      );

      assert.deepEqual(
        yield* desktopDriverOf(conversationId, after(60_000)),
        Option.some({
          userId: first,
          heldUntil: after(90_000),
        }),
      );

      assert.equal(yield* handBackDesktop(conversationId, first), true);
      assert.deepEqual(yield* desktopDriverOf(conversationId, after(60_000)), Option.none());
      assert.equal(yield* takeOverDesktop(conversationId, second, after(HOLD_MS), after(2)), true);

      assert.equal(
        yield* takeOverDesktop(conversationId, first, after(200_000), after(HOLD_MS + 1)),
        true,
      );

      assert.equal(
        yield* renewDesktopTakeover(conversationId, second, after(250_000), after(HOLD_MS + 2)),
        false,
      );
    }),
  );

  it.effect("a member who cannot see the agent reads neither it nor its driver", () =>
    Effect.gen(function* () {
      const { owner, agentId, conversationId } = yield* openDesktop;
      const stranger = yield* openAccount;
      yield* openWorkspace(stranger);
      yield* takeOverDesktop(conversationId, owner, after(HOLD_MS), TAKEN);

      const seen = yield* readVisibleDesktop(yield* memberDb(owner), agentId);

      assert.deepEqual(
        Option.map(seen, ({ agent, driver }) => ({ conversationId: agent.conversationId, driver })),
        Option.some({ conversationId, driver: { userId: owner, heldUntil: after(HOLD_MS) } }),
      );

      assert.deepEqual(
        yield* readVisibleDesktop(yield* memberDb(stranger), agentId),
        Option.none(),
      );
    }),
  );
});
