import { expect, it } from "@effect/vitest";
import { Effect, Logger } from "effect";
import { decodeGitHubDelivery } from "./github-delivery.js";

it.effect("a delivery that does not decode is logged by its event, never its payload", () => {
  const logged: string[] = [];

  return Effect.gen(function* () {
    const read = yield* decodeGitHubDelivery("push", {
      ref: "refs/heads/main",
      compare: "https://github.com/Acme/Relay/compare/secret-words",
    });

    expect(read).toBeUndefined();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain("push");
    expect(logged[0]).not.toMatch(/refs\/heads|secret-words/u);
  }).pipe(
    Effect.provide(
      Logger.layer([
        Logger.make(({ message, cause }) => logged.push(JSON.stringify([message, cause]))),
      ]),
    ),
  );
});
