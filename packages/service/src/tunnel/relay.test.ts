import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { TUNNEL_CLOSE, TUNNEL_KIND } from "@repo/features/sandbox-tunnel-wire";
import { SANDBOX_STATE } from "@repo/features/terminal-wire";
import { SandboxUnavailable } from "@repo/sandbox";
import { Effect, Option, Stream } from "effect";
import type { SandboxOpen } from "../agents/terminal/agent-sandbox.js";
import { relayTunnel } from "./relay.js";

const RUNNING: SandboxOpen = {
  state: SANDBOX_STATE.RUNNING,
  running: { name: "fixture-sandbox", running: "fixture-running" },
};

const closedAfterFailedConnect = (after: SandboxOpen) =>
  Effect.gen(function* () {
    const closes: number[] = [];
    let sandbox: SandboxOpen = RUNNING;

    yield* relayTunnel(
      {
        frames: Stream.never,
        send: () => Effect.void,
        close: (code) => Effect.sync(() => void closes.push(code)),
      },
      {
        userId: "fixture-user",
        agentId: "fixture-agent",
        bridge: { kind: TUNNEL_KIND.MIRROR, workspace: true },
      },
      {
        reach: () => Effect.succeed(Option.some({ sessionId: "fixture-session" })),
        open: () => Effect.sync(() => sandbox),
        connect: () =>
          Effect.suspend(() => {
            sandbox = after;

            return Effect.fail(new SandboxUnavailable({}));
          }),
      },
    );

    return closes;
  });

it.effect("a sandbox put away while its tunnel connects closes it as not running", () =>
  Effect.gen(function* () {
    const putAway = yield* closedAfterFailedConnect({ state: SANDBOX_STATE.STOPPED });
    assert.deepEqual(putAway, [TUNNEL_CLOSE.NOT_RUNNING]);

    const standing = yield* closedAfterFailedConnect(RUNNING);
    assert.deepEqual(standing, [TUNNEL_CLOSE.UNAVAILABLE]);
  }),
);
