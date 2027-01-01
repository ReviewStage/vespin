import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { Redis } from "../../core/redis.js";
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

  it.effect("one of several members asking at once takes the desktop", () =>
    Effect.gen(function* () {
      const { conversationId } = yield* openDesktop;
      const members = yield* Effect.all([openAccount, openAccount, openAccount, openAccount]);

      const taken = yield* Effect.forEach(
        members,
        (member) => takeOverDesktop(conversationId, member, after(HOLD_MS), TAKEN),
        { concurrency: "unbounded" },
      );

      assert.equal(taken.filter(Boolean).length, 1);
      assert.deepEqual(
        yield* desktopDriverOf(conversationId, TAKEN),
        Option.some({ userId: members[taken.indexOf(true)], heldUntil: after(HOLD_MS) }),
      );
    }),
  );

  it.effect("a member's second view never shortens their hold", () =>
    Effect.gen(function* () {
      const { owner, conversationId } = yield* openDesktop;
      yield* takeOverDesktop(conversationId, owner, after(HOLD_MS), TAKEN);

      assert.equal(yield* takeOverDesktop(conversationId, owner, after(30_000), TAKEN), true);
      assert.equal(yield* renewDesktopTakeover(conversationId, owner, after(40_000), TAKEN), true);
      assert.deepEqual(
        yield* desktopDriverOf(conversationId, TAKEN),
        Option.some({ userId: owner, heldUntil: after(HOLD_MS) }),
      );
    }),
  );

  it.effect("a hold leaves Redis once it lapses, and renewing it keeps it longer", () =>
    Effect.gen(function* () {
      const { owner, conversationId } = yield* openDesktop;
      const other = yield* openAccount;
      const { use } = yield* Redis;
      const key = `desktop-driver:${conversationId}`;
      const left = use((client) => client.pttl(key));

      yield* takeOverDesktop(conversationId, owner, after(HOLD_MS), TAKEN);
      const taken = yield* left;
      assert.ok(taken > 0 && taken <= HOLD_MS);

      yield* renewDesktopTakeover(conversationId, owner, after(10 * HOLD_MS), TAKEN);
      assert.ok((yield* left) > HOLD_MS);

      yield* use((client) => client.pexpireat(key, 1));
      assert.deepEqual(yield* desktopDriverOf(conversationId, TAKEN), Option.none());
      assert.equal(
        yield* renewDesktopTakeover(conversationId, owner, after(HOLD_MS), TAKEN),
        false,
      );
      assert.equal(yield* takeOverDesktop(conversationId, other, after(HOLD_MS), TAKEN), true);
    }),
  );

  it.effect("a hold on one workspace's desktop leaves another's alone", () =>
    Effect.gen(function* () {
      const one = yield* openDesktop;
      const two = yield* openDesktop;
      yield* takeOverDesktop(one.conversationId, one.owner, after(HOLD_MS), TAKEN);

      assert.deepEqual(yield* desktopDriverOf(two.conversationId, TAKEN), Option.none());
      assert.equal(
        yield* takeOverDesktop(two.conversationId, two.owner, after(HOLD_MS), TAKEN),
        true,
      );
      assert.equal(yield* handBackDesktop(two.conversationId, two.owner), true);
      assert.deepEqual(
        yield* desktopDriverOf(one.conversationId, TAKEN),
        Option.some({ userId: one.owner, heldUntil: after(HOLD_MS) }),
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
