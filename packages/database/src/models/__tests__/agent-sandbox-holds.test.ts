import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { AGENT_SANDBOX_BEAT_KIND, type AgentSandboxBeatKind } from "../../schemas/agent-sandbox.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import {
  agentSandboxHeld,
  agentSandboxHolds,
  recordAgentSandboxBeat,
  recordAgentSandboxTerminalEnded,
  recordAgentSandboxTerminalOpened,
  WORK_BEATS,
} from "../agent-sandbox-holds.js";
import { recordAgentSandboxOpen } from "../agent-sandboxes.js";

const OPENED = new Date("2026-12-08T18:00:00Z");

const after = (ms: number) => new Date(OPENED.getTime() + ms);

const openSandbox = Effect.gen(function* () {
  const db = yield* Database;
  const owner = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: owner, name: "Test User", email: `${owner}@app.test` });
  const agentId = yield* openAgentOnOwnTask(owner, yield* openWorkspace(owner));
  const sandboxName = `agent-sandbox-${randomUUID()}`;
  yield* recordAgentSandboxOpen(agentId, { sandboxName, at: OPENED, writtenBefore: OPENED });

  return sandboxName;
});

const beatAt = (sandboxName: string, kind: AgentSandboxBeatKind, ms: number) =>
  recordAgentSandboxBeat(sandboxName, { kind, holder: "panel" }, after(ms));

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
});
