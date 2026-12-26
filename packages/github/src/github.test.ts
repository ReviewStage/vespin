import { generateKeyPairSync } from "node:crypto";
import { assert, describe, it } from "@effect/vitest";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import Bottleneck from "bottleneck";
import { Effect, Layer, Redacted } from "effect";
import { GitHub } from "./github.js";
import { GitHubHoldStore } from "./github-hold-store.js";

const REPOSITORY = { owner: "octo", repo: "hello" } as const;

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const emptyHoldStore = Layer.succeed(
  GitHubHoldStore,
  GitHubHoldStore.of({
    read: () => Effect.succeed(undefined),
    hold: () => Effect.die(new Error("this test meets no rate limit")),
    lift: () => Effect.void,
  }),
);

function layerAnswering(answer: (url: string) => Response) {
  return GitHub.layer({
    appId: 1,
    privateKey: Redacted.make(privateKey),
    userAgent: "github-module-test",
    throttleGroups: { write: new Bottleneck.Group({ maxConcurrent: 1 }) },
  }).pipe(Layer.provide(Layer.mergeAll(fakeHttpClientLayer(answer), emptyHoldStore)));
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
