import { expect, it } from "@effect/vitest";
import { noDatabase } from "@repo/database/testing/no-database";
import { PRODUCT_EVENT } from "@repo/features/analytics";
import { unparsedWire } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Exit } from "effect";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { sentTelemetry } from "../testing/sent-telemetry.js";
import { recordEvents } from "./events.js";

const MEMBER = "user-private-fixture";

const BATCH_EVENTS = 50;

const BATCHES_WITHIN_LIMIT = 2;

it.effect("a batch past the member's limit is refused and counted by its scope alone", () =>
  Effect.gen(function* () {
    const batch = unparsedWire({
      events: Array.from({ length: BATCH_EVENTS }, () => ({
        name: PRODUCT_EVENT.CALL_SHARE_START,
        at: 1,
        properties: {},
      })),
    });

    const record = recordEvents(MEMBER, batch, { projectApiKey: "phc_fixture" }).pipe(
      Effect.provide([noDatabase, noNetwork]),
    );

    yield* Effect.replicateEffect(Effect.exit(record), BATCHES_WITHIN_LIMIT);
    let last: unknown;

    const seen = yield* sentTelemetry(
      Effect.flatMap(Effect.exit(record), (exit) =>
        Effect.sync(() => {
          last = exit;
        }),
      ),
    );

    expect(last).toEqual(Exit.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED));
    expect(seen.metrics("app.rate_limit.rejected")).toEqual([
      { value: 1, attributes: { scope: "events" } },
    ]);
    expect(seen.warnings).toEqual([{ message: "rate limit rejected", scope: "events" }]);
    expect(seen.text).not.toContain(MEMBER);
  }),
);
