import { assert, it } from "@effect/vitest";
import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, vi } from "vitest";
import { BOX_NAME, runningBox } from "../provider/running-vercel-box.js";
import { SandboxSessions } from "./sessions.js";
import { vercelSandboxSessionsLayer } from "./vercel-sessions.js";

afterEach(() => {
  vi.restoreAllMocks();
});

it.effect("a session read past its deadline aborts the SDK's call", () =>
  Effect.gen(function* () {
    const box = runningBox();
    const signals: AbortSignal[] = [];
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(box, "listSessions").mockImplementation((params) => {
      if (params?.signal !== undefined) signals.push(params.signal);

      return new Promise(() => {});
    });

    const sessions = yield* SandboxSessions;
    const reading = yield* Effect.forkChild(sessions.endedBeforeDelete(BOX_NAME));
    yield* TestClock.adjust("10 seconds");
    const ended = yield* Fiber.join(reading);

    assert.deepEqual(
      {
        unread: "unread" in ended ? ended.unread._tag : undefined,
        aborted: signals.map((each) => each.aborted),
      },
      { unread: "SandboxUnavailable", aborted: [true] },
    );
  }).pipe(Effect.provide(vercelSandboxSessionsLayer)),
);
