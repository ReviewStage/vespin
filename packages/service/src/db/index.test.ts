import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { sentTelemetry } from "../testing/sent-telemetry.js";
import { createPool } from "./index.js";

const SERVER_WORDS = ["fixture", "server", "words"].join("-");

it.effect("an idle client the database drops is counted and reported without its message", () =>
  Effect.gen(function* () {
    const pool = createPool("postgres://fixture@database.invalid/fixture");
    const dropped = Object.assign(new Error(SERVER_WORDS), { code: "57P01" });

    const seen = yield* sentTelemetry(
      Effect.sync(() => {
        pool.emit("error", dropped, undefined);
      }),
    );

    yield* Effect.promise(() => pool.end());

    expect(seen.metrics("app.db.errors")).toEqual([
      { value: 1, attributes: { kind: "IdleClientDropped", code: "57P01" } },
    ]);
    expect(seen.events).toMatchObject([
      { level: "warning", extra: { kind: "IdleClientDropped", code: "57P01" } },
    ]);
    expect(seen.text).not.toContain(SERVER_WORDS);
  }),
);
