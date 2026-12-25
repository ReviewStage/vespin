import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { connectAcp } from "./acp.js";
import { openApprovals } from "./approvals.js";
import { FAKE_SESSION, fakeAgy } from "./testing/fake-agy.js";

it.effect("signs an agent in by its auth method before it opens a session", () => {
  const fake = fakeAgy([{ prompts: [] }]);

  return Effect.gen(function* () {
    const agent = yield* connectAcp({
      name: "an agent",
      command: { executable: "agent", args: ["stdio"], cwd: "/repository", env: {} },
      authMethod: "api_key",
      permissions: {
        approvals: yield* openApprovals({ emit: () => Effect.void }),
        allowed: () => true,
        allowForAgent: () => undefined,
      },
      onUpdate: () => Effect.void,
      onExit: () => Effect.void,
    });

    const session = yield* agent.openSession({
      cwd: "/repository",
      mcpServers: [],
      session: undefined,
    });

    assert.equal(session.id, FAKE_SESSION);
    assert.deepEqual(
      fake.spawned[0]?.received.map(({ method, params }) => [method, params]),
      [
        ["initialize", { protocolVersion: 1, clientCapabilities: {} }],
        ["authenticate", { methodId: "api_key" }],
        ["session/new", { cwd: "/repository", mcpServers: [] }],
      ],
    );
  }).pipe(Effect.scoped, Effect.provide(fake.layer));
});
