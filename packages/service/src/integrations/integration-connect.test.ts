import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { type ConnectTokenResponse, UserAuthorizationRequiredError } from "@vercel/connect";
import { Duration, Effect, Logger, Redacted, Result } from "effect";
import { TestClock } from "effect/testing";
import {
  type ConnectSdk,
  type ConnectTokenStore,
  INTEGRATION_CONNECT_FAILURE,
  vercelConnector,
} from "./integration-connect.js";

it.effect(
  "two subjects are two grants: each reads its own token, and revoking one leaves the other",
  () =>
    Effect.gen(function* () {
      const grants = new Map([
        ["user-1", "token-acme"],
        ["subject-2", "token-personal"],
      ]);

      const sdk: ConnectSdk = {
        startAuthorization: () => Promise.reject(new Error("this suite begins no sign-in")),
        getTokenResponse: (_connector, { subject }) => {
          const token = subject.type === "user" ? grants.get(subject.id) : undefined;

          return token === undefined
            ? Promise.reject(
                new UserAuthorizationRequiredError("no grant", {
                  code: "user_authorization_required",
                }),
              )
            : Promise.resolve({
                token,
                expiresAt: 0,
                connector: { id: "c_1", uid: "oauth/notion", type: "oauth" },
              });
        },
        revokeToken: (_connector, { subject }) => {
          if (subject.type === "user") grants.delete(subject.id);

          return Promise.resolve();
        },
      };

      const connector = vercelConnector("oauth/notion", sdk);

      const tokenOf = (subject: string) =>
        Effect.map(Effect.result(connector.token(subject, { fresh: true })), (read) =>
          Result.isSuccess(read) ? Redacted.value(read.success.token) : read.failure.reason,
        );

      assert.deepEqual(
        [yield* tokenOf("user-1"), yield* tokenOf("subject-2")],
        ["token-acme", "token-personal"],
      );
      yield* connector.revoke("subject-2");
      assert.deepEqual(
        [yield* tokenOf("user-1"), yield* tokenOf("subject-2")],
        ["token-acme", INTEGRATION_CONNECT_FAILURE.NOT_AUTHORIZED],
      );
    }),
);

it.effect(
  "a grant's workspace name is the account's name at the provider, and nothing shaped like a credential or the connector's own id is",
  () =>
    Effect.gen(function* () {
      const answering = (fields: Partial<ConnectTokenResponse>) => {
        const sdk: ConnectSdk = {
          startAuthorization: () => Promise.reject(new Error("this suite begins no sign-in")),
          getTokenResponse: () =>
            Promise.resolve({
              token: "token-acme",
              expiresAt: 0,
              connector: { id: "c_1", uid: "oauth/notion", type: "oauth" },
              ...fields,
            }),
          revokeToken: () => Promise.reject(new Error("this suite revokes nothing")),
        };

        return Effect.map(
          vercelConnector("oauth/notion", sdk).token("user-1", { fresh: true }),
          (issued) => issued.accountName,
        );
      };

      assert.equal(yield* answering({ metadata: { workspace_name: "Acme" } }), "Acme");
      assert.equal(yield* answering({ metadata: { team: { name: "Acme Eng" } } }), "Acme Eng");
      assert.equal(yield* answering({ name: "oauth/notion" }), undefined);
      assert.equal(yield* answering({ metadata: { workspace_name: "Bearer 0000" } }), undefined);
      assert.equal(
        yield* answering({ name: "dean.stratakos2026@gmail.example" }),
        "dean.stratakos2026@gmail.example",
      );
      assert.equal(yield* answering({ name: "secret=abc123@corp.example" }), undefined);
      assert.equal(yield* answering({ name: `${"a".repeat(60)}@corp.example` }), undefined);
      assert.equal(yield* answering({}), undefined);
    }),
);

const CONNECTOR = "oauth/notion";

const HOUR = Duration.toMillis(Duration.hours(1));

const RING = Result.getOrThrow(
  parseKeyRing(Redacted.make(`1:${Buffer.alloc(32, 9).toString("base64")}`)),
);

function cachedConnector({
  expiresAt = HOUR,
  broken = false,
}: {
  readonly expiresAt?: number;
  readonly broken?: boolean;
} = {}) {
  const entries = new Map<string, unknown>();
  const ttls: (number | undefined)[] = [];
  const asked: string[] = [];

  const answer = <A>(run: () => A): Promise<A> =>
    broken
      ? Promise.reject(new Error("the cache is down: token-1 user-1"))
      : Promise.resolve(run());

  const store: ConnectTokenStore = {
    get: (key) => answer(() => entries.get(key) ?? null),
    set: (key, value, options) =>
      answer(() => {
        entries.set(key, value);
        ttls.push(options?.ttl);
      }),
    delete: (key) =>
      answer(() => {
        entries.delete(key);
      }),
  };

  const sdk: ConnectSdk = {
    startAuthorization: () => Promise.reject(new Error("this suite begins no sign-in")),
    getTokenResponse: (_connector, { subject }, options) => {
      assert.equal(options?.forceRefresh, true, "the SDK's own cache must never answer");
      asked.push(subject.type === "user" ? subject.id : "");

      return Promise.resolve({
        token: `token-${asked.length}`,
        expiresAt,
        metadata: { workspace_name: "Acme" },
        connector: { id: "c_1", uid: CONNECTOR, type: "oauth" },
      });
    },
    revokeToken: () => Promise.resolve(),
  };

  const connector = vercelConnector(CONNECTOR, sdk, { store, ring: RING });

  const read = (subject = "user-1", fresh = false) =>
    Effect.map(connector.token(subject, { fresh }), ({ token, accountName }) => [
      Redacted.value(token),
      accountName,
    ]);

  return { asked, connector, entries, read, ttls };
}

it.effect("a kept token answers the next read, sealed under a key that names nobody", () =>
  Effect.gen(function* () {
    const { asked, entries, read } = cachedConnector();

    assert.deepEqual(yield* read(), ["token-1", "Acme"]);
    assert.deepEqual(yield* read(), ["token-1", "Acme"]);
    assert.deepEqual(asked, ["user-1"]);
    const stored = JSON.stringify([...entries]);

    for (const clear of ["token-1", "Acme", "user-1", CONNECTOR]) {
      assert.ok(!stored.includes(clear), clear);
    }
  }),
);

it.effect("a token is kept until five minutes before it expires, and never past 45 minutes", () =>
  Effect.gen(function* () {
    const minutes = (count: number) => Duration.toMillis(Duration.minutes(count));
    const soon = cachedConnector({ expiresAt: minutes(15) });
    const far = cachedConnector({ expiresAt: 24 * HOUR });
    const unexpiring = cachedConnector({ expiresAt: 0 });
    const ending = cachedConnector({ expiresAt: minutes(5) });

    for (const { read } of [soon, far, unexpiring, ending]) yield* read();
    assert.deepEqual(
      [soon.ttls, far.ttls, unexpiring.ttls, ending.ttls],
      [[600], [2700], [2700], []],
    );

    yield* TestClock.adjust("9 minutes");
    assert.deepEqual(yield* soon.read(), ["token-1", "Acme"]);
    yield* TestClock.adjust("1 minute");
    assert.deepEqual(yield* soon.read(), ["token-2", "Acme"]);
    assert.deepEqual(yield* far.read(), ["token-1", "Acme"]);
    yield* TestClock.adjust("35 minutes");
    assert.deepEqual(yield* far.read(), ["token-2", "Acme"]);
  }),
);

it.effect("a fresh read passes the cache over and replaces what it held", () =>
  Effect.gen(function* () {
    const { read } = cachedConnector();

    yield* read();
    assert.deepEqual(yield* read("user-1", true), ["token-2", "Acme"]);
    assert.deepEqual(yield* read(), ["token-2", "Acme"]);
  }),
);

it.effect("revoking a grant drops its kept token and leaves another subject's", () =>
  Effect.gen(function* () {
    const { asked, connector, read } = cachedConnector();

    yield* read("user-1");
    yield* read("subject-2");
    yield* connector.revoke("user-1");
    assert.deepEqual(yield* read("subject-2"), ["token-2", "Acme"]);
    assert.deepEqual(yield* read("user-1"), ["token-3", "Acme"]);
    assert.deepEqual(asked, ["user-1", "subject-2", "user-1"]);
  }),
);

it.effect("an entry moved from another subject or altered is asked for again", () =>
  Effect.gen(function* () {
    const { entries, read } = cachedConnector();

    yield* read("user-1");
    const [first] = entries.keys();
    yield* read("subject-2");
    const second = [...entries.keys()].find((key) => key !== first);
    assert.ok(first !== undefined && second !== undefined);

    entries.set(second, entries.get(first));
    assert.deepEqual(yield* read("subject-2"), ["token-3", "Acme"]);

    entries.set(first, "not a seal");
    assert.deepEqual(yield* read("user-1"), ["token-4", "Acme"]);
  }),
);

it.effect(
  "a cache that is down costs a request, never the token, and its warning names nothing",
  () => {
    const lines: string[] = [];
    const logger = Logger.make(({ message }) => void lines.push(JSON.stringify(message)));

    return Effect.gen(function* () {
      const { connector, read } = cachedConnector({ broken: true });

      assert.deepEqual(yield* read(), ["token-1", "Acme"]);
      assert.deepEqual(yield* read("user-1", true), ["token-2", "Acme"]);
      yield* connector.revoke("user-1");
      assert.equal(lines.length, 5);
      assert.ok(!/token-\d|user-1|Acme/u.test(lines.join()));
    }).pipe(Effect.provide(Logger.layer([logger])));
  },
);
