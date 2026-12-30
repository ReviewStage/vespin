import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import {
  type FakeResponder,
  fakeHttpClientLayer,
  HTTP_STATUS,
  jsonResponse,
} from "@repo/wire/testing";
import { Effect, Exit, Fiber, type Scope, Stream } from "effect";
import { loopbackConsent } from "../loopback-consent.js";
import { AccountClient, type StoredAccount } from "./client.js";
import { AccountSessionManager } from "./session-manager.js";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "./snapshot.js";

const STORED_ID = "user-1";

const STORED: StoredAccount = {
  accessToken: "access",
  refreshToken: "refresh",
  id: STORED_ID,
  email: "dev@example.com",
  provider: ACCOUNT_PROVIDER.GITHUB,
};

function manager(options: {
  stored?: StoredAccount;
  revoke?: (token: string) => Effect.Effect<void, Error>;
  client?: AccountClient;
  identity?: { id: string; email: string };
  sessionUserId?: string;
  sessionEmail?: string;
}): Effect.Effect<
  {
    instance: AccountSessionManager;
    changes: string[];
    events: string[];
    authorizations: { redirectUri: string; state: string }[];
    opened: string[];
    endedSessions: string[];
    stored: () => StoredAccount | undefined;
  },
  never,
  Scope.Scope
> {
  return Effect.gen(function* () {
    let stored = options.stored;
    const changes: string[] = [];
    const events: string[] = [];
    const authorizations: { redirectUri: string; state: string }[] = [];
    const opened: string[] = [];
    const endedSessions: string[] = [];

    const userInfo: AccountClient["userInfo"] = () =>
      Effect.succeed({
        ...(options.identity ?? { id: STORED_ID, email: STORED.email }),
        provider: STORED.provider,
      });

    const refresh: AccountClient["refresh"] = () =>
      Effect.succeed({ accessToken: "new-access", refreshToken: "new-refresh" });

    const exchangeCode: AccountClient["exchangeCode"] = () =>
      Effect.succeed({ accessToken: "issued-access", refreshToken: "issued-refresh" });

    const exchangeSessionCode: AccountClient["exchangeSessionCode"] = () =>
      Effect.succeed({
        sessionToken: "signed-session",
        userId: options.sessionUserId ?? STORED_ID,
        email: options.sessionEmail ?? STORED.email,
      });

    const deleteUser: AccountClient["deleteUser"] = () => Effect.void;

    // SAFETY: Fixture client implements only the AccountClient methods the manager calls.
    const fixtureClient = {
      revoke: options.revoke ?? (() => Effect.void),
      userInfo,
      refresh,
      authorizeUrl: (input: { redirectUri: string; state: string; codeChallenge: string }) => {
        authorizations.push(input);

        return `https://accounts.example/authorize?state=${encodeURIComponent(input.state)}`;
      },
      exchangeCode,
      exchangeSessionCode,
      endSession: (token: string): Effect.Effect<void, Error> =>
        Effect.sync(() => {
          endedSessions.push(token);
        }),
      deleteUser,
    } as AccountClient;

    const instance = yield* AccountSessionManager.make({
      client: options.client ?? fixtureClient,
      store: {
        readAccount: () => Effect.sync(() => stored),
        accountToRevoke: () => Effect.sync(() => Effect.succeed(stored)),
        setAccount: (next) =>
          Effect.sync(() => {
            stored = next;

            return { status: ACCOUNT_STATUS.SIGNED_IN, ...next };
          }),
        clearAccount: () =>
          Effect.sync(() => {
            stored = undefined;

            return { status: ACCOUNT_STATUS.SIGNED_OUT };
          }),
      },
      hostedServiceBaseUrl: "https://example.com",
      requiresAccount: true,
      openExternal: async (url) => {
        opened.push(url);
      },
      openConsent: loopbackConsent,
      report: () => undefined,
      startCapabilities: Effect.sync(() => {
        events.push("start");
      }),
      stopCapabilities: Effect.sync(() => {
        events.push("stop");
      }),
      closeKept: Effect.sync(() => {
        events.push("close kept");
      }),
    });

    const subscription = yield* instance.changes;
    yield* Effect.forkScoped(
      Stream.runForEach(subscription, (account) => Effect.sync(() => changes.push(account.status))),
    );

    return {
      instance,
      changes,
      events,
      authorizations,
      opened,
      endedSessions,
      stored: () => stored,
    };
  });
}

it.effect("sign out closes capabilities, clears storage, broadcasts, then revokes", () =>
  Effect.gen(function* () {
    const calls: string[] = [];

    const subject = yield* manager({
      stored: STORED,
      revoke: () =>
        Effect.sync(() => {
          calls.push("revoke");
        }),
    });

    subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
    yield* subject.instance.signOut({ revokeRemote: true });
    yield* Effect.repeat(Effect.yieldNow, { times: 20 });
    assert.deepEqual(subject.events, ["stop"]);
    assert.deepEqual(subject.changes, [ACCOUNT_STATUS.SIGNED_OUT, ACCOUNT_STATUS.SIGNED_OUT]);
    assert.deepEqual(calls, ["revoke"]);
    assert.equal(subject.stored(), undefined);
  }),
);

function refreshingClient(tokenEndpoint: (request: Request) => Promise<Response>): AccountClient {
  const fetchStub: FakeResponder = async (input, init) => {
    const request = new Request(input, init);

    if (request.url.endsWith("/oauth2/userinfo")) {
      return jsonResponse({ error: "invalid_token" }, HTTP_STATUS.UNAUTHORIZED);
    }

    if (request.url.endsWith("/oauth2/token")) return tokenEndpoint(request);
    throw new Error(`unexpected request to ${request.url}`);
  };

  return new AccountClient({
    baseUrl: "https://vespin.dev/api/auth",
    clientId: "desktop",
    httpClient: fakeHttpClientLayer(fetchStub),
  });
}

it.effect.each<readonly [label: string, tokenEndpoint: () => Response]>([
  [
    "a grant refused with invalid_grant",
    () =>
      jsonResponse({ error: "invalid_grant", error_description: "Refresh token was revoked" }, 400),
  ],
  [
    "a renewed token refused at once",
    () => jsonResponse({ access_token: "renewed-access", refresh_token: "renewed-refresh" }),
  ],
])("a renewal ending in %s signs the account out", ([, tokenEndpoint]) =>
  Effect.gen(function* () {
    const subject = yield* manager({
      stored: STORED,
      client: refreshingClient(() => Promise.resolve(tokenEndpoint())),
    });

    subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });

    yield* subject.instance.refresh();

    assert.equal(subject.instance.snapshot.status, ACCOUNT_STATUS.SIGNED_OUT);
    assert.equal(subject.stored(), undefined);
  }),
);

async function armed(authorizations: readonly unknown[]): Promise<void> {
  while (authorizations.length === 0) await new Promise((resolve) => setImmediate(resolve));
}

function grantCode(authorizations: readonly { redirectUri: string; state: string }[]) {
  return Effect.gen(function* () {
    yield* Effect.promise(() => armed(authorizations));
    // SAFETY: `armed` returns only once the first authorization was composed.
    const { redirectUri, state } = authorizations[0] as { redirectUri: string; state: string };
    const callback = new URL(redirectUri);
    callback.searchParams.set("state", state);
    callback.searchParams.set("code", "auth-code");

    return yield* Effect.promise(() => fetch(callback, { redirect: "manual" }));
  });
}

function returnCode(page: URL, code = "session-code") {
  return Effect.promise(async () => {
    const back = new URL(page.searchParams.get("return_to") ?? "");
    back.searchParams.set("code", code);
    back.searchParams.set("state", page.searchParams.get("state") ?? "");

    return fetch(back);
  });
}

async function openedPage(opened: readonly string[]): Promise<URL> {
  while (opened.length === 0) await new Promise((resolve) => setImmediate(resolve));

  // SAFETY: the loop returns only once a page was opened.
  return new URL(opened[0] as string);
}

it.effect(
  "a browser signed in as someone else hands over nothing, and the session it handed is ended",
  () =>
    Effect.gen(function* () {
      const subject = yield* manager({ stored: STORED, sessionUserId: "user-2" });
      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      const asked = yield* Effect.forkChild(Effect.exit(subject.instance.obtainSession()));

      yield* returnCode(yield* Effect.promise(() => openedPage(subject.opened)));

      const refused = yield* Fiber.join(asked);
      assert.equal(Exit.isFailure(refused), true);
      assert.deepEqual(subject.stored(), STORED);
      assert.deepEqual(subject.endedSessions, ["signed-session"]);
    }),
);

it.effect("a sign-out ends the Mac's session on the service along with its tokens", () =>
  Effect.gen(function* () {
    const subject = yield* manager({ stored: { ...STORED, sessionToken: "signed-session" } });
    subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });

    yield* subject.instance.signOut({ revokeRemote: true });

    assert.deepEqual(subject.endedSessions, ["signed-session"]);
    assert.equal(subject.stored(), undefined);
  }),
);

it.effect("a sign-in again that lands replaces the standing session and revokes its token", () =>
  Effect.gen(function* () {
    const revoked: string[] = [];

    const subject = yield* manager({
      stored: STORED,
      revoke: (token) =>
        Effect.sync(() => {
          revoked.push(token);
        }),
    });

    subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
    const pending = yield* Effect.forkChild(subject.instance.signInAgain(ACCOUNT_PROVIDER.GITHUB));
    yield* grantCode(subject.authorizations);

    assert.equal(yield* Fiber.join(pending), true);
    assert.equal(subject.instance.snapshot.status, ACCOUNT_STATUS.SIGNED_IN);
    assert.equal(subject.stored()?.refreshToken, "issued-refresh");
    assert.deepEqual(revoked, [STORED.refreshToken]);
    assert.equal(subject.events.includes("stop"), false);
  }),
);

it.effect(
  "a sign-in again that lands on another account is refused, its tokens revoked, and the standing session kept",
  () =>
    Effect.gen(function* () {
      const revoked: string[] = [];

      const subject = yield* manager({
        stored: STORED,
        identity: { id: "user-2", email: "someone@example.com" },
        revoke: (token) =>
          Effect.sync(() => {
            revoked.push(token);
          }),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });

      const refused = yield* Effect.forkChild(
        Effect.exit(subject.instance.signInAgain(ACCOUNT_PROVIDER.GITHUB)),
      );

      yield* grantCode(subject.authorizations);

      assert.equal(Exit.isFailure(yield* Fiber.join(refused)), true);
      assert.deepEqual(subject.stored(), STORED);
      assert.deepEqual(revoked, ["issued-refresh"]);
    }),
);

it.effect("an account stored without an id still refuses a session for another address", () =>
  Effect.gen(function* () {
    const { id: _id, ...unnamed } = STORED;
    const subject = yield* manager({ stored: unnamed, sessionEmail: "someone@example.com" });
    subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...unnamed });
    const asked = yield* Effect.forkChild(Effect.exit(subject.instance.obtainSession()));

    yield* returnCode(yield* Effect.promise(() => openedPage(subject.opened)));

    assert.equal(Exit.isFailure(yield* Fiber.join(asked)), true);
    assert.deepEqual(subject.stored(), unnamed);
    assert.deepEqual(subject.endedSessions, ["signed-session"]);
  }),
);
