import { expect, it } from "@effect/vitest";
import { LIVE_POLL_URL } from "@repo/features/live-wire";
import { WORKSPACE_MEMBERS_READ } from "@repo/features/workspace-live";
import { Duration, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { Reporter } from "./effect/seams.js";
import { firstReadOf, followTakingRows, LIVE_RESTART, restarting } from "./live-follow.js";

it.effect(
  "a read that never decodes is reported once by its name, however often it is retried",
  () =>
    Effect.gen(function* () {
      const reports: string[] = [];
      let tries = 0;

      const undecodable = {
        url: LIVE_POLL_URL,
        queries: {
          members: {
            capability: LIVE_POLL_URL,
            queryFingerprint: "fingerprint",
            expiresAt: 0,
            rows: [{ name: "Ada Lovelace" }],
          },
        },
      };

      const following = yield* restarting(
        Effect.suspend(() => {
          tries += 1;

          return followTakingRows(
            { poll: () => Effect.succeed(undecodable) },
            firstReadOf(undecodable),
            WORKSPACE_MEMBERS_READ.rows,
            () => Effect.void,
          ).pipe(Effect.ignore, Effect.as(true));
        }),
      ).pipe(
        Effect.provideService(Reporter, { report: (message) => reports.push(message) }),
        Effect.forkChild,
      );

      yield* TestClock.adjust(Duration.times(LIVE_RESTART, 3));
      yield* Fiber.interrupt(following);

      expect(tries).toBeGreaterThan(1);
      expect(reports).toEqual([
        "The live read workspaceMembers did not decode: SchemaError: Composite at former (MissingKey)",
      ]);
    }),
);
