import { expect, it } from "@effect/vitest";
import { Effect, Logger } from "effect";
import { heldProjection } from "./native-projection.js";

it.effect(
  "a saved projection that does not decode is logged by its field, and none saved is not",
  () => {
    const logged: string[] = [];

    return Effect.gen(function* () {
      expect(yield* heldProjection(null)).toEqual({});
      expect(logged).toEqual([]);

      expect(
        yield* heldProjection({ session: "session", keptAliveAt: "a member's words" }),
      ).toEqual({});
      expect(logged).toHaveLength(1);
      expect(logged[0]).toMatch(/^Error .*keptAliveAt/);
      expect(logged[0]).not.toContain("a member's words");
    }).pipe(
      Effect.provide(
        Logger.layer([
          Logger.make(({ logLevel, message }) => {
            logged.push(`${logLevel} ${[message].flat().map(String).join(" ")}`);
          }),
        ]),
      ),
    );
  },
);
