import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { Redis, RedisFailure } from "../../core/redis.js";
import {
  AGENT_SANDBOX_BEAT_KIND,
  AGENT_SANDBOX_STATE,
  type AgentSandboxBeatKind,
  agentSandboxTable,
} from "../../schemas/agent-sandbox.js";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import {
  agentSandboxHeld,
  agentSandboxHolds,
  heldAgentSandboxes,
  recordAgentSandboxBeat,
  recordAgentSandboxTerminalEnded,
  recordAgentSandboxTerminalOpened,
  WORK_BEATS,
} from "../agent-sandbox-holds.js";
import { recordAgentSandboxDiscarded, recordAgentSandboxOpen } from "../agent-sandboxes.js";

const OPENED = new Date("2026-12-08T18:00:00Z");

const after = (ms: number) => new Date(OPENED.getTime() + ms);

const openSandbox = Effect.gen(function* () {
  const owner = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(owner, yield* openWorkspace(owner));
  const sandboxName = `agent-sandbox-${randomUUID()}`;
  yield* recordAgentSandboxOpen(agentId, { sandboxName, at: OPENED, writtenBefore: OPENED });

  return sandboxName;
});

const beatAt = (sandboxName: string, kind: AgentSandboxBeatKind, ms: number) =>
  recordAgentSandboxBeat(sandboxName, { kind, holder: "panel" }, after(ms));

const sweptAt = (sandboxName: string, ms: number) =>
  Effect.map(heldAgentSandboxes(after(ms), 100), (held) =>
    held.some((each) => each.sandboxName === sandboxName),
  );

const trackedAt = (sandboxName: string) =>
  Effect.flatMap(Redis, ({ use }) =>
    use((client) => client.zscore("agent-sandboxes-beating", sandboxName)),
  );

it.layer(getTestDB())("a sandbox's holds", (it) => {
  it.effect("an open chat's beat a little early is written and holds its sandbox two minutes", () =>
    Effect.gen(function* () {
      const sandboxName = yield* openSandbox;

      assert.equal(yield* beatAt(sandboxName, AGENT_SANDBOX_BEAT_KIND.CHAT, 0), true);
      assert.equal(yield* beatAt(sandboxName, AGENT_SANDBOX_BEAT_KIND.CHAT, 30_000), false);
      assert.equal(yield* beatAt(sandboxName, AGENT_SANDBOX_BEAT_KIND.CHAT, 59_700), true);

      assert.equal(yield* agentSandboxHeld(sandboxName, after(120_500)), true);
      assert.equal(yield* agentSandboxHeld(sandboxName, after(180_500)), false);
    }),
  );

  it.effect("a Browser view's beat two and a half minutes old no longer holds its sandbox", () =>
    Effect.gen(function* () {
      const sandboxName = yield* openSandbox;

      assert.equal(yield* beatAt(sandboxName, AGENT_SANDBOX_BEAT_KIND.VIEW, 0), true);
      assert.equal(yield* agentSandboxHeld(sandboxName, after(90_000)), true);
      assert.equal(yield* agentSandboxHeld(sandboxName, after(150_000)), false);
    }),
  );

  it.effect(
    "a running repository copy's beat holds its sandbox against a stop for work alone",
    () =>
      Effect.gen(function* () {
        const sandboxName = yield* openSandbox;

        assert.equal(yield* beatAt(sandboxName, AGENT_SANDBOX_BEAT_KIND.COPY, 0), true);
        assert.equal(yield* agentSandboxHeld(sandboxName, after(90_000), WORK_BEATS), true);
      }),
  );

  it.effect(
    "a terminal holds its sandbox only while a relay attached to it beats, and not once ended",
    () =>
      Effect.gen(function* () {
        const sandboxName = yield* openSandbox;
        yield* recordAgentSandboxTerminalOpened(sandboxName, "terminal-1", after(0));

        assert.equal(yield* agentSandboxHeld(sandboxName, after(1_000)), false);

        const attached = { kind: AGENT_SANDBOX_BEAT_KIND.TERMINAL, holder: "terminal-1" };
        assert.equal(yield* recordAgentSandboxBeat(sandboxName, attached, after(1_000)), true);
        assert.equal(yield* agentSandboxHeld(sandboxName, after(60_000), WORK_BEATS), true);

        yield* recordAgentSandboxTerminalEnded(sandboxName, "terminal-1");
        assert.equal(yield* agentSandboxHeld(sandboxName, after(60_000)), false);
      }),
  );

  it.effect("a sandbox's holds name its fresh beats, and no stale one", () =>
    Effect.gen(function* () {
      const sandboxName = yield* openSandbox;
      yield* beatAt(sandboxName, AGENT_SANDBOX_BEAT_KIND.VIEW, 0);
      yield* beatAt(sandboxName, AGENT_SANDBOX_BEAT_KIND.CHAT, 60_000);
      yield* beatAt(sandboxName, AGENT_SANDBOX_BEAT_KIND.TERMINAL, 60_000);

      assert.deepEqual(yield* agentSandboxHolds(sandboxName, after(150_000)), [
        AGENT_SANDBOX_BEAT_KIND.TERMINAL,
        AGENT_SANDBOX_BEAT_KIND.CHAT,
      ]);
      assert.deepEqual(yield* agentSandboxHolds(sandboxName, after(150_000), WORK_BEATS), [
        AGENT_SANDBOX_BEAT_KIND.TERMINAL,
      ]);
    }),
  );

  it.effect("the sweep finds a live sandbox until its last beat's two minutes run out", () =>
    Effect.gen(function* () {
      const redis = yield* Redis;
      const sandboxName = yield* openSandbox;
      yield* beatAt(sandboxName, AGENT_SANDBOX_BEAT_KIND.CHAT, 0);

      const [left] = yield* redis.use((client) =>
        client.hpttl(`agent-sandbox-beats:${sandboxName}`, `${AGENT_SANDBOX_BEAT_KIND.CHAT}:panel`),
      );

      assert.ok(left !== undefined && left > 110_000 && left <= 120_000);
      assert.equal(yield* sweptAt(sandboxName, 119_999), true);
      assert.equal(yield* sweptAt(sandboxName, 120_000), false);

      yield* beatAt(sandboxName, AGENT_SANDBOX_BEAT_KIND.CHAT, 60_000);
      assert.equal(yield* sweptAt(sandboxName, 179_999), true);

      yield* recordAgentSandboxDiscarded(sandboxName);
      assert.equal(yield* trackedAt(sandboxName), null);
    }),
  );

  it.effect("a beat drops the sandboxes whose last beat ran out, and keeps the others", () =>
    Effect.gen(function* () {
      const [stale, beating, latest] = [yield* openSandbox, yield* openSandbox, yield* openSandbox];

      yield* beatAt(stale, AGENT_SANDBOX_BEAT_KIND.CHAT, 0);
      yield* beatAt(beating, AGENT_SANDBOX_BEAT_KIND.CHAT, 1);
      assert.equal(yield* trackedAt(stale), OPENED.getTime());

      yield* beatAt(latest, AGENT_SANDBOX_BEAT_KIND.CHAT, 120_000);
      assert.equal(yield* trackedAt(stale), null);
      assert.equal(yield* trackedAt(beating), after(1).getTime());
      assert.equal(yield* trackedAt(latest), after(120_000).getTime());
    }),
  );

  it.effect("a released sandbox holds nothing, and one never recorded takes no beat", () =>
    Effect.gen(function* () {
      const sandboxName = yield* openSandbox;
      yield* beatAt(sandboxName, AGENT_SANDBOX_BEAT_KIND.CHAT, 0);
      yield* recordAgentSandboxDiscarded(sandboxName);

      assert.equal(yield* agentSandboxHeld(sandboxName, after(1_000)), false);
      assert.equal(yield* beatAt("agent-sandbox-unknown", AGENT_SANDBOX_BEAT_KIND.CHAT, 0), false);
    }),
  );

  it.effect("a sandbox is released though Redis cannot delete its beats", () =>
    Effect.gen(function* () {
      const redis = yield* Redis;
      const sandboxName = yield* openSandbox;

      yield* recordAgentSandboxDiscarded(sandboxName).pipe(
        Effect.provideService(Redis, {
          ...redis,
          use: () => Effect.fail(new RedisFailure({ reason: "down" })),
        }),
      );

      const [stored] = yield* Database.use((db) =>
        db
          .select({ state: agentSandboxTable.state })
          .from(agentSandboxTable)
          .where(eq(agentSandboxTable.sandboxName, sandboxName)),
      );

      assert.equal(stored?.state, AGENT_SANDBOX_STATE.RELEASED);
    }),
  );
});
