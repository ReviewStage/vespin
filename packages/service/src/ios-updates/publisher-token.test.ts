import { it } from "@effect/vitest";
import { IOS_UPDATES_PUBLISHER } from "@repo/features/ios-updates-wire";
import { Effect, Option } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import {
  PUBLISHER_KEY_ID,
  PUBLISHER_NOW_SECONDS,
  publisherSigner,
  rsaKeyPair,
} from "../testing/ios-update-publisher.js";
import {
  githubActionsKeys,
  PUBLISHER_REFUSAL,
  type PublisherKeys,
  PublisherKeysUnavailable,
  publisherKeysOf,
  verifyPublisher,
} from "./publisher-token.js";

const signer = publisherSigner();

const atNow = TestClock.setTime(PUBLISHER_NOW_SECONDS * 1000);

const reasonOf = <R = never>(token: string, keys: PublisherKeys<R> = signer.keys) =>
  verifyPublisher(token, keys).pipe(
    Effect.match({ onSuccess: () => "admitted", onFailure: (refused) => refused.reason }),
  );

it.effect("a token from the iOS OTA workflow on main is admitted as its run", () =>
  Effect.gen(function* () {
    yield* atNow;
    const publisher = yield* verifyPublisher(signer.mint(), signer.keys);

    expect(publisher).toEqual({
      repository: IOS_UPDATES_PUBLISHER.REPOSITORY,
      ref: IOS_UPDATES_PUBLISHER.REF,
      jobWorkflowRef: IOS_UPDATES_PUBLISHER.JOB_WORKFLOW_REF,
      sha: "0123456789abcdef0123456789abcdef01234567",
      runId: "42",
    });
  }),
);

it.effect("an audience list naming the iOS updates audience is admitted", () =>
  Effect.gen(function* () {
    yield* atNow;
    const token = signer.mint({ aud: ["sts.amazonaws.com", IOS_UPDATES_PUBLISHER.OIDC_AUDIENCE] });

    expect(yield* reasonOf(token)).toBe("admitted");
  }),
);

it.effect(
  "a token from another repository, branch, workflow, audience, or issuer is refused for that claim",
  () =>
    Effect.gen(function* () {
      yield* atNow;

      const cases = [
        [{ repository: "someone/vespin" }, PUBLISHER_REFUSAL.REPOSITORY],
        [{ repository: "ReviewStage/vespin-fork" }, PUBLISHER_REFUSAL.REPOSITORY],
        [{ ref: "refs/heads/feature" }, PUBLISHER_REFUSAL.REF],
        [{ ref: "refs/pull/12/merge" }, PUBLISHER_REFUSAL.REF],
        [
          { job_workflow_ref: "ReviewStage/vespin/.github/workflows/ci.yml@refs/heads/main" },
          PUBLISHER_REFUSAL.WORKFLOW,
        ],
        [
          {
            job_workflow_ref: "ReviewStage/vespin/.github/workflows/ios-ota.yml@refs/heads/feature",
          },
          PUBLISHER_REFUSAL.WORKFLOW,
        ],
        [{ aud: "https://github.com/ReviewStage" }, PUBLISHER_REFUSAL.AUDIENCE],
        [{ aud: ["sts.amazonaws.com"] }, PUBLISHER_REFUSAL.AUDIENCE],
        [{ iss: "https://token.actions.example.com" }, PUBLISHER_REFUSAL.ISSUER],
      ] as const;

      const reasons = yield* Effect.forEach(cases, ([claims]) => reasonOf(signer.mint(claims)));

      expect(reasons).toEqual(cases.map(([, reason]) => reason));
    }),
);

it.effect("an expired token and one not yet valid are refused beyond a minute's skew", () =>
  Effect.gen(function* () {
    yield* atNow;

    expect(
      yield* Effect.forEach(
        [
          { exp: PUBLISHER_NOW_SECONDS - 61 },
          { exp: PUBLISHER_NOW_SECONDS - 30 },
          { nbf: PUBLISHER_NOW_SECONDS + 61 },
          { nbf: PUBLISHER_NOW_SECONDS + 30 },
        ],
        (claims) => reasonOf(signer.mint(claims)),
      ),
    ).toEqual([PUBLISHER_REFUSAL.EXPIRED, "admitted", PUBLISHER_REFUSAL.NOT_YET_VALID, "admitted"]);
  }),
);

it.effect(
  "a token signed by another key, under an unknown key id, or with another algorithm is refused",
  () =>
    Effect.gen(function* () {
      yield* atNow;
      const forger = rsaKeyPair();
      const genuine = signer.mint();
      const [header, payload] = genuine.split(".");
      const tampered = `${header}.${Buffer.from(JSON.stringify({ repository: "x" })).toString("base64url")}.${genuine.split(".")[2]}`;

      expect(
        yield* Effect.forEach(
          [
            signer.mintWith(forger.privateKey),
            signer.mint({}, { kid: "rotated-away" }),
            signer.mint({}, { alg: "HS256" }),
            `${header}.${payload}.`,
            tampered,
            "not-a-token",
          ],
          (token) => reasonOf(token),
        ),
      ).toEqual([
        PUBLISHER_REFUSAL.SIGNATURE,
        PUBLISHER_REFUSAL.UNKNOWN_KEY,
        PUBLISHER_REFUSAL.MALFORMED,
        PUBLISHER_REFUSAL.MALFORMED,
        PUBLISHER_REFUSAL.MALFORMED,
        PUBLISHER_REFUSAL.MALFORMED,
      ]);
    }),
);

it.effect("a key set that cannot be fetched refuses as unavailable rather than as forged", () =>
  Effect.gen(function* () {
    yield* atNow;

    const reason = yield* reasonOf(signer.mint(), () =>
      Effect.fail(new PublisherKeysUnavailable({})),
    );

    expect(reason).toBe(PUBLISHER_REFUSAL.KEYS_UNAVAILABLE);
  }),
);

it.effect("GitHub's key set is read for its RSA keys by key id, skipping any other", () =>
  Effect.gen(function* () {
    yield* atNow;
    const jwk = signer.publicKey.export({ format: "jwk" });

    const keys = publisherKeysOf({
      keys: [
        { ...jwk, kid: PUBLISHER_KEY_ID, alg: "RS256", use: "sig" },
        { kty: "EC", kid: "elliptic", crv: "P-256", x: "a", y: "b" },
        { kty: "RSA", kid: "broken" },
      ],
    });

    expect([...keys.keys()]).toEqual([PUBLISHER_KEY_ID]);

    const admitted = yield* reasonOf(signer.mint(), (keyId) =>
      Effect.succeed(Option.fromUndefinedOr(keys.get(keyId))),
    );

    expect(admitted).toBe("admitted");
  }),
);

interface KeyFetches {
  count: number;
  failing: boolean;
}

const keySetClient = (fetches: KeyFetches) =>
  HttpClient.make((request) =>
    Effect.sync(() => {
      fetches.count += 1;
      const jwk = signer.publicKey.export({ format: "jwk" });

      return HttpClientResponse.fromWeb(
        request,
        fetches.failing
          ? new Response("unavailable", { status: 503 })
          : Response.json({ keys: [{ ...jwk, kid: PUBLISHER_KEY_ID }] }),
      );
    }),
  );

it.effect(
  "GitHub's key set is fetched once for concurrent and repeated unknown key ids, and again only after a minute",
  () =>
    Effect.gen(function* () {
      yield* atNow;
      const fetches: KeyFetches = { count: 0, failing: false };
      const keys = githubActionsKeys();

      const reasons = yield* Effect.forEach(
        [signer.mint(), signer.mint({}, { kid: "forged-a" }), signer.mint({}, { kid: "forged-b" })],
        (token) => reasonOf(token, keys),
        { concurrency: 1 },
      ).pipe(Effect.provideService(HttpClient.HttpClient, keySetClient(fetches)));

      yield* TestClock.adjust("61 seconds");

      const later = yield* reasonOf(signer.mint({}, { kid: "forged-c" }), keys).pipe(
        Effect.provideService(HttpClient.HttpClient, keySetClient(fetches)),
      );

      expect(reasons).toEqual([
        "admitted",
        PUBLISHER_REFUSAL.UNKNOWN_KEY,
        PUBLISHER_REFUSAL.UNKNOWN_KEY,
      ]);
      expect(later).toBe(PUBLISHER_REFUSAL.UNKNOWN_KEY);
      expect(fetches.count).toBe(2);
    }),
);

it.effect(
  "a failed key set fetch is not retried for a minute, and every token meanwhile is refused as unavailable",
  () =>
    Effect.gen(function* () {
      yield* atNow;
      const fetches: KeyFetches = { count: 0, failing: true };
      const keys = githubActionsKeys();

      const ask = reasonOf(signer.mint(), keys).pipe(
        Effect.provideService(HttpClient.HttpClient, keySetClient(fetches)),
      );

      const failed = yield* Effect.all([ask, ask, ask], { concurrency: "unbounded" });

      fetches.failing = false;
      const meanwhile = yield* ask;
      yield* TestClock.adjust("61 seconds");
      const recovered = yield* ask;

      expect(failed).toEqual([
        PUBLISHER_REFUSAL.KEYS_UNAVAILABLE,
        PUBLISHER_REFUSAL.KEYS_UNAVAILABLE,
        PUBLISHER_REFUSAL.KEYS_UNAVAILABLE,
      ]);
      expect(meanwhile).toBe(PUBLISHER_REFUSAL.KEYS_UNAVAILABLE);
      expect(recovered).toBe("admitted");
      expect(fetches.count).toBe(2);
    }),
);
