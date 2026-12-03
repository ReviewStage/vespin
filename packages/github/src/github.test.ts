import { generateKeyPairSync } from "node:crypto";
import { assert, describe, it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import Bottleneck from "bottleneck";
import { Effect, Layer, Redacted } from "effect";
import { GitHub } from "./github.js";
import { type GitHubHold, GitHubHoldStore } from "./github-hold-store.js";
import type { GitHubRateScope } from "./github-identity.js";

const REPOSITORY = { owner: "octo", repo: "hello" } as const;

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

function memoryHoldStore(): Layer.Layer<GitHubHoldStore> {
  const holds = new Map<string, GitHubHold>();
  const keyOf = (scope: GitHubRateScope) => JSON.stringify(scope);

  return Layer.succeed(
    GitHubHoldStore,
    GitHubHoldStore.of({
      read: (scope) => Effect.sync(() => holds.get(keyOf(scope))),
      hold: (scope, now, waits) =>
        Effect.sync(() => {
          const standing = holds.get(keyOf(scope));
          const holding = standing !== undefined && standing.heldUntil > now;
          const strikes = (standing?.strikes ?? 0) + (holding ? 0 : 1);
          const wait = waits[Math.min(strikes, waits.length) - 1] ?? waits[0];
          const until = Math.max(standing?.heldUntil.getTime() ?? 0, now.getTime() + wait);
          const hold = { heldUntil: new Date(until), strikes };
          holds.set(keyOf(scope), hold);

          return hold;
        }),
      lift: (scope, now) =>
        Effect.sync(() => {
          const standing = holds.get(keyOf(scope));

          if (standing !== undefined && standing.heldUntil <= now) holds.delete(keyOf(scope));
        }),
    }),
  );
}

function layerAnswering(answer: (url: string) => Response) {
  return GitHub.layer({
    appId: 1,
    privateKey: Redacted.make(privateKey),
    userAgent: "github-module-test",
    throttleGroups: { write: new Bottleneck.Group({ maxConcurrent: 1 }) },
  }).pipe(Layer.provide(Layer.mergeAll(fakeHttpClientLayer(answer), memoryHoldStore())));
}

describe("GitHub", () => {
  it.effect(
    "fails a listing that still names a next page at its bound, rather than answering part of it",
    () => {
      const layer = layerAnswering((url) =>
        Response.json([{ name: "main" }], {
          headers: { link: `<${url.split("?")[0]}?page=9>; rel="next"` },
        }),
      );

      return Effect.gen(function* () {
        const github = yield* GitHub;

        const listed = yield* github
          .asMember(Redacted.make("gho_member"))
          .paginate("GET /repos/{owner}/{repo}/branches", REPOSITORY, { maxPages: 2 })
          .pipe(Effect.flip);

        assert.strictEqual(listed._tag, "GitHubUnreadable");
      }).pipe(Effect.provide(layer));
    },
  );
});
