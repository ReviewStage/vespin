import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "@effect/vitest";
import {
  type FakeResponder,
  fakeHttpClientLayer,
  HTTP_STATUS,
  jsonResponse,
} from "@repo/wire/testing";
import { Clock, Deferred, Duration, Effect, Exit, Fiber, type Scope, Stream } from "effect";
import { TestClock } from "effect/testing";
import { loopbackConsent } from "../loopback-consent.js";
import { AccountClient, type StoredAccount } from "./client.js";
import { type AccountRenewalWindow, AccountSessionManager } from "./session-manager.js";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "./snapshot.js";

const STORED: StoredAccount = {
  accessToken: "access",
  refreshToken: "refresh",
  id: "user-1",
  email: "dev@example.com",
  provider: ACCOUNT_PROVIDER.GITHUB,
};

function manager(options: {
  stored?: StoredAccount;
  revoke?: (token: string) => Effect.Effect<void, Error>;
  exchangeCode?: (input: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
  }) => Effect.Effect<{ accessToken: string; refreshToken: string }, Error>;
  client?: AccountClient;
  /** Who the service says a token belongs to; the stored account's person unless given. */
  identity?: { id: string; email: string };
  /** The capability start a sign-in runs; recording "start" unless given. */
  startCapabilities?: Effect.Effect<void>;
  /** The capability stop a sign-out runs; recording "stop" unless given. */
  stopCapabilities?: Effect.Effect<void>;
  /** The refresh grant's answer; new tokens unless given. */
  refresh?: AccountClient["refresh"];
  /** Held before the credential is cleared, so a sign-out can be cut mid-way. */
  beforeClear?: Effect.Effect<void>;
  /** Whose session the hand-off's exchange answers; the stored account's person unless given. */
  sessionUserId?: string;
  /** That session's account's address; the stored account's unless given. */
  sessionEmail?: string;
  /** How the service answers a deletion; a deleted account unless given. */
  deleteUser?: AccountClient["deleteUser"];
  /** How the service answers an identity read; the identity above unless given. */
  userInfo?: AccountClient["userInfo"];
  /** When a renewal may run; none unless given. */
  renewalWindow?: AccountRenewalWindow;
  /** Every write not marked a renewal dies, as the iPhone's does while its Keychain refuses and a renewal's own write is held. */
  refusesPlainWrites?: boolean;
}): Effect.Effect<
  {
    instance: AccountSessionManager;
    changes: string[];
    events: string[];
    authorizations: { redirectUri: string; state: string }[];
    opened: string[];
    sessionExchanges: { code: string; state: string; codeVerifier: string }[];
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
    const sessionExchanges: { code: string; state: string; codeVerifier: string }[] = [];
    const endedSessions: string[] = [];

    // SAFETY: Fixture client implements only the AccountClient methods the manager calls.
    const fixtureClient = {
      revoke: options.revoke ?? (() => Effect.void),
      userInfo:
        options.userInfo ??
        (() =>
          Effect.succeed({
            ...(options.identity ?? { id: STORED.id, email: STORED.email }),
            provider: STORED.provider,
          })),
      refresh:
        options.refresh ??
        (() => Effect.succeed({ accessToken: "new-access", refreshToken: "new-refresh" })),
      authorizeUrl: (input: { redirectUri: string; state: string; codeChallenge: string }) => {
        authorizations.push(input);

        return `https://accounts.example/authorize?state=${encodeURIComponent(input.state)}`;
      },
      exchangeCode:
        options.exchangeCode ??
        (() => Effect.succeed({ accessToken: "issued-access", refreshToken: "issued-refresh" })),
      exchangeSessionCode: (input: {
        code: string;
        state: string;
        codeVerifier: string;
      }): Effect.Effect<
        { sessionToken: string; userId: string | undefined; email: string },
        Error
      > =>
        Effect.sync(() => {
          sessionExchanges.push(input);

          return {
            sessionToken: "signed-session",
            userId: options.sessionUserId ?? STORED.id,
            email: options.sessionEmail ?? STORED.email,
          };
        }),
      endSession: (token: string): Effect.Effect<void, Error> =>
        Effect.sync(() => {
          endedSessions.push(token);
        }),
      deleteUser: options.deleteUser ?? (() => Effect.void),
    } as AccountClient;

    const instance = yield* AccountSessionManager.make({
      client: options.client ?? fixtureClient,
      store: {
        readAccount: () => Effect.sync(() => stored),
        setAccount: (next, write) =>
          options.refusesPlainWrites === true && write?.renewal !== true
            ? Effect.die(new Error("The Keychain refused the write."))
            : Effect.sync(() => {
                stored = next;

                return { status: ACCOUNT_STATUS.SIGNED_IN, ...next };
              }),
        clearAccount: () =>
          Effect.gen(function* () {
            if (options.beforeClear) yield* options.beforeClear;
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
      startCapabilities:
        options.startCapabilities ??
        Effect.sync(() => {
          events.push("start");
        }),
      stopCapabilities:
        options.stopCapabilities ??
        Effect.sync(() => {
          events.push("stop");
        }),
      ...(options.renewalWindow === undefined
        ? undefined
        : { renewalWindow: options.renewalWindow }),
    });

    // The subscriber every test is: a fiber forked into the test's own scope,
    // pumping every snapshot the instance settles on, exactly as
    // `compose-account.ts`'s `lifetime` does over the same `changes` stream.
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
      sessionExchanges,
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
    // The subscriber is a separate fiber pumping the published snapshots, so
    // enough turns are given for it to have drained both before they are read.
    yield* Effect.repeat(Effect.yieldNow, { times: 20 });
    assert.deepEqual(subject.events, ["stop"]);
    assert.deepEqual(subject.changes, [ACCOUNT_STATUS.SIGNED_OUT, ACCOUNT_STATUS.SIGNED_OUT]);
    assert.deepEqual(calls, ["revoke"]);
    assert.equal(subject.stored(), undefined);
  }),
);

/**
 * The real `AccountClient` over the ambient `HttpClient`, so the renewal
 * decision below runs through the actual conversion this PR made rather than
 * a synthetic error object: a network the token endpoint cannot be reached
 * over must never be read as the service's own refusal.
 */
function refreshingClient(
  tokenEndpoint: (request: Request) => Promise<Response>,
  userInfoEndpoint: (request: Request) => Response = () =>
    jsonResponse({ error: "invalid_token" }, HTTP_STATUS.UNAUTHORIZED),
): AccountClient {
  const fetchStub: FakeResponder = async (input, init) => {
    const request = new Request(input, init);

    if (request.url.endsWith("/oauth2/userinfo")) return userInfoEndpoint(request);

    if (request.url.endsWith("/oauth2/token")) return tokenEndpoint(request);
    throw new Error(`unexpected request to ${request.url}`);
  };

  return new AccountClient({
    baseUrl: "https://vespin.dev/api/auth",
    clientId: "desktop",
    httpClient: fakeHttpClientLayer(fetchStub),
  });
}

it.effect(
  "a refused token renews only while the platform's window stands open, and keeps the account signed in on what it holds meanwhile",
  () =>
    Effect.gen(function* () {
      let open = false;
      let grants = 0;

      const subject = yield* manager({
        stored: STORED,
        client: refreshingClient(
          () => {
            grants += 1;

            return Promise.resolve(
              jsonResponse({ access_token: "renewed-access", refresh_token: "renewed-refresh" }),
            );
          },
          // The stored token is refused; the renewed one names the stored account.
          (request) =>
            request.headers.get("authorization") === "Bearer renewed-access"
              ? jsonResponse({ sub: STORED.id, email: STORED.email })
              : jsonResponse({ error: "invalid_token" }, HTTP_STATUS.UNAUTHORIZED),
        ),
        renewalWindow: {
          open: () => open,
          whileFinishing: (use) => use(Effect.succeed(Duration.infinity)),
        },
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });

      // An app in the background: the refused token is not traded, and nothing is signed out.
      yield* subject.instance.refresh();
      assert.equal(grants, 0);
      assert.equal(subject.stored()?.refreshToken, STORED.refreshToken);
      assert.equal(subject.instance.snapshot.status, ACCOUNT_STATUS.SIGNED_IN);

      // Back in the foreground, the same refusal renews and keeps the rotated token.
      open = true;
      yield* subject.instance.refresh();
      assert.equal(grants, 1);
      assert.equal(subject.stored()?.refreshToken, "renewed-refresh");
    }),
);

it.effect(
  "a renewal whose identity comes back unchanged writes nothing more, so a held renewal never fails its caller",
  () =>
    Effect.gen(function* () {
      const subject = yield* manager({
        stored: STORED,
        refusesPlainWrites: true,
        client: refreshingClient(
          () =>
            Promise.resolve(
              jsonResponse({ access_token: "renewed-access", refresh_token: "renewed-refresh" }),
            ),
          (request) =>
            request.headers.get("authorization") === "Bearer renewed-access"
              ? jsonResponse({ sub: STORED.id, email: STORED.email })
              : jsonResponse({ error: "invalid_token" }, HTTP_STATUS.UNAUTHORIZED),
        ),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      yield* subject.instance.refresh();

      assert.equal(subject.stored()?.refreshToken, "renewed-refresh");
      assert.equal(subject.instance.snapshot.status, ACCOUNT_STATUS.SIGNED_IN);
    }),
);

/**
 * A token endpoint that rotates as Better Auth's provider does under
 * `refreshTokenReuseInterval: 60`, timed on the test's clock: a spent
 * token presented again within a minute of its rotation is answered with
 * the pair that rotation issued, and past it deletes the account's whole
 * chain. The first rotation commits and then loses its answer, as a
 * connection dropped on the way back does; with `losesEvery`, every answer
 * after it is lost too.
 */
function rotatingTokenEndpoint(now: () => number, options: { losesEvery?: boolean } = {}) {
  const spent = new Map<string, { readonly at: number; readonly answer: Response }>();
  const service = { current: STORED.refreshToken, issued: 0, wiped: false };
  let loseAnswer = true;

  const refused = () =>
    jsonResponse({ error: "invalid_grant", error_description: "invalid refresh token" }, 400);

  const endpoint = async (request: Request): Promise<Response> => {
    const presented = new URLSearchParams(await request.text()).get("refresh_token") ?? "";
    const rotation = spent.get(presented);

    if (service.wiped) return refused();

    if (rotation !== undefined) {
      if (now() - rotation.at < 60_000) {
        if (options.losesEvery === true) throw new TypeError("The request timed out");

        return rotation.answer.clone();
      }

      service.wiped = true;

      return refused();
    }

    if (presented !== service.current) return refused();
    service.issued += 1;

    const pair = {
      access_token: `access-${service.issued}`,
      refresh_token: `refresh-${service.issued}`,
    };

    spent.set(presented, { at: now(), answer: jsonResponse(pair) });
    service.current = pair.refresh_token;

    if (loseAnswer) {
      loseAnswer = false;
      throw new TypeError("The network connection was lost.");
    }

    return jsonResponse(pair);
  };

  return { endpoint, service };
}

it.effect(
  "a grant whose answer was lost presents its token again within the service's minute, so the rotated pair is kept and the chain stands",
  () =>
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      const tokens = rotatingTokenEndpoint(() => clock.currentTimeMillisUnsafe());

      const subject = yield* manager({
        stored: STORED,
        client: refreshingClient(tokens.endpoint, (request) =>
          request.headers.get("authorization")?.startsWith("Bearer access-") === true
            ? jsonResponse({ sub: STORED.id, email: STORED.email })
            : jsonResponse({ error: "invalid_token" }, HTTP_STATUS.UNAUTHORIZED),
        ),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      const renewing = yield* Effect.forkChild(subject.instance.refresh());
      yield* TestClock.adjust(Duration.seconds(5));
      yield* Fiber.join(renewing);

      // The next refused call comes once the minute is long past, as after a launch.
      yield* TestClock.adjust(Duration.minutes(5));
      yield* subject.instance.refresh();

      assert.equal(tokens.service.wiped, false);
      assert.equal(subject.stored()?.refreshToken, "refresh-1");
      assert.equal(subject.instance.snapshot.status, ACCOUNT_STATUS.SIGNED_IN);
    }),
);

/**
 * The test's clock, but with every wait it runs overrunning by `away`, as when
 * iOS suspends the app while a timer stands: the timer fires on its return,
 * long after it was due.
 */
function suspendingClock(clock: Clock.Clock, away: Duration.Duration): Clock.Clock {
  let offset = 0;
  const millis = () => clock.currentTimeMillisUnsafe() + offset;
  const nanos = () => BigInt(millis()) * 1_000_000n;

  return {
    currentTimeMillisUnsafe: millis,
    currentTimeMillis: Effect.sync(millis),
    currentTimeNanosUnsafe: nanos,
    currentTimeNanos: Effect.sync(nanos),
    monotonicTimeNanosUnsafe: nanos,
    monotonicTimeNanos: Effect.sync(nanos),
    sleep: (duration) =>
      Effect.andThen(
        clock.sleep(duration),
        Effect.sync(() => {
          offset += Duration.toMillis(away);
        }),
      ),
  };
}

it.effect(
  "a resend whose wait outlasted the service's minute, as when iOS suspends the app, is never sent, so the chain stands",
  () =>
    Effect.gen(function* () {
      const clock = suspendingClock(yield* Clock.Clock, Duration.minutes(5));
      const tokens = rotatingTokenEndpoint(() => clock.currentTimeMillisUnsafe());

      const subject = yield* manager({
        stored: STORED,
        client: refreshingClient(tokens.endpoint, (request) =>
          request.headers.get("authorization")?.startsWith("Bearer access-") === true
            ? jsonResponse({ sub: STORED.id, email: STORED.email })
            : jsonResponse({ error: "invalid_token" }, HTTP_STATUS.UNAUTHORIZED),
        ),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });

      const renewing = yield* Effect.forkChild(
        Effect.provideService(subject.instance.refresh(), Clock.Clock, clock),
      );

      yield* TestClock.adjust(Duration.seconds(5));
      yield* Fiber.join(renewing);

      assert.equal(tokens.service.wiped, false);
    }),
);

it.effect(
  "a resend refused while the first grant's rotation is still being written is sent again, so the account stays signed in on the rotated pair",
  () =>
    Effect.gen(function* () {
      let grants = 0;

      const subject = yield* manager({
        stored: STORED,
        client: refreshingClient(
          () => {
            grants += 1;

            // The first grant outlives the client's deadline while the service rotates.
            if (grants === 1) return Promise.reject(new TypeError("The request timed out"));

            // Better Auth marks the spent token revoked before it saves the answer it replays.
            if (grants === 2) {
              return Promise.resolve(
                jsonResponse(
                  { error: "invalid_grant", error_description: "invalid refresh token" },
                  400,
                ),
              );
            }

            return Promise.resolve(
              jsonResponse({ access_token: "access-1", refresh_token: "refresh-1" }),
            );
          },
          (request) =>
            request.headers.get("authorization") === "Bearer access-1"
              ? jsonResponse({ sub: STORED.id, email: STORED.email })
              : jsonResponse({ error: "invalid_token" }, HTTP_STATUS.UNAUTHORIZED),
        ),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      const renewing = yield* Effect.forkChild(subject.instance.refresh());

      // A second at a time, so each answer settles before the clock moves past its wait.
      for (let second = 0; second < 10; second += 1) {
        yield* Effect.promise(() => turns(10));
        yield* TestClock.adjust(Duration.seconds(1));
      }

      yield* Fiber.join(renewing);

      assert.equal(subject.stored()?.refreshToken, "refresh-1");
      assert.equal(subject.instance.snapshot.status, ACCOUNT_STATUS.SIGNED_IN);
    }),
);

it.effect(
  "a renewal whose resends the service keeps failing ends once no resend fits the window, so its callers aren't held past it",
  () =>
    Effect.gen(function* () {
      const subject = yield* manager({
        stored: STORED,
        client: refreshingClient(() =>
          Promise.resolve(jsonResponse({ error: "server_error" }, 503)),
        ),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      const renewing = yield* Effect.forkChild(subject.instance.refresh());

      // A second at a time, to the window's end and a little past it.
      for (let second = 0; second < 47; second += 1) {
        yield* Effect.promise(() => turns(10));
        yield* TestClock.adjust(Duration.seconds(1));
      }

      yield* Effect.promise(() => turns(10));
      assert.notEqual(renewing.pollUnsafe(), undefined, "the renewal still waits");
      assert.equal(subject.instance.snapshot.status, ACCOUNT_STATUS.SIGNED_IN);
    }),
);

it.effect(
  "a later renewal of a token whose grant is still unanswered keeps the first grant's window, so no resend reaches the service past its minute",
  () =>
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;

      const tokens = rotatingTokenEndpoint(() => clock.currentTimeMillisUnsafe(), {
        losesEvery: true,
      });

      const subject = yield* manager({ stored: STORED, client: refreshingClient(tokens.endpoint) });
      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });

      // The first renewal, every answer lost, then a call refused again at 50 s, still inside the service's minute.
      const first = yield* Effect.forkChild(subject.instance.refresh());

      const later = yield* Effect.forkChild(
        Effect.andThen(Effect.sleep(Duration.seconds(50)), subject.instance.refresh()),
      );

      // A second at a time, so each lost answer settles before the clock moves past its wait.
      for (let second = 0; second < 120; second += 1) {
        yield* Effect.promise(() => turns(10));
        yield* TestClock.adjust(Duration.seconds(1));
      }

      yield* Fiber.join(first);
      yield* Fiber.join(later);

      assert.equal(tokens.service.wiped, false);
    }),
);

it.effect(
  "a resend the service's rate limit refused leaves the grant unanswered, so a later renewal of its token keeps the first grant's window",
  () =>
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;

      const tokens = rotatingTokenEndpoint(() => clock.currentTimeMillisUnsafe(), {
        losesEvery: true,
      });

      let grants = 0;

      // The first grant rotates and its answer is lost; the rate limit refuses what follows until 50 s, before reading the token.
      const limited = (request: Request) => {
        grants += 1;

        if (grants > 1 && clock.currentTimeMillisUnsafe() < 50_000) {
          return Promise.resolve(jsonResponse({ message: "Too many requests" }, 429));
        }

        return tokens.endpoint(request);
      };

      const subject = yield* manager({ stored: STORED, client: refreshingClient(limited) });
      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      const first = yield* Effect.forkChild(subject.instance.refresh());

      const later = yield* Effect.forkChild(
        Effect.andThen(Effect.sleep(Duration.seconds(50)), subject.instance.refresh()),
      );

      // A second at a time, so each answer settles before the clock moves past its wait.
      for (let second = 0; second < 120; second += 1) {
        yield* Effect.promise(() => turns(10));
        yield* TestClock.adjust(Duration.seconds(1));
      }

      yield* Fiber.join(first);
      yield* Fiber.join(later);

      assert.equal(tokens.service.wiped, false);
    }),
);

/** A hold that ends `ms` after it is read first, counted down on the test's clock. */
function holdEndingIn(clock: Clock.Clock, ms: number): AccountRenewalWindow {
  const endsAt = clock.currentTimeMillisUnsafe() + ms;

  return {
    open: () => true,
    whileFinishing: (use) =>
      use(Effect.sync(() => Duration.millis(endsAt - clock.currentTimeMillisUnsafe()))),
  };
}

it.effect(
  "no grant is sent with too little of the platform's hold left for the request's own deadline, so none is cut off with its token spent",
  () =>
    Effect.gen(function* () {
      let grants = 0;

      const subject = yield* manager({
        stored: STORED,
        client: refreshingClient(() => {
          grants += 1;

          return Promise.resolve(
            jsonResponse({ access_token: "renewed-access", refresh_token: "renewed-refresh" }),
          );
        }),
        // Less than the account client's 15-second deadline on one request.
        renewalWindow: holdEndingIn(yield* Clock.Clock, 10_000),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      yield* subject.instance.refresh();

      assert.equal(grants, 0);
      assert.equal(subject.stored()?.refreshToken, STORED.refreshToken);
      assert.equal(subject.instance.snapshot.status, ACCOUNT_STATUS.SIGNED_IN);
    }),
);

it.effect(
  "a grant whose answer was lost is sent again only while the hold has room for it, since a resend may be the one that rotates",
  () =>
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      const holdEndsAt = clock.currentTimeMillisUnsafe() + 22_000;
      const leftAtEachSend: number[] = [];

      const subject = yield* manager({
        stored: STORED,
        client: refreshingClient(() => {
          leftAtEachSend.push(holdEndsAt - clock.currentTimeMillisUnsafe());

          return Promise.reject(new TypeError("The network connection was lost."));
        }),
        renewalWindow: holdEndingIn(clock, 22_000),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      const renewing = yield* Effect.forkChild(subject.instance.refresh());

      // A second at a time, so each lost answer settles before the clock moves past its wait.
      for (let second = 0; second < 60; second += 1) {
        yield* Effect.promise(() => turns(10));
        yield* TestClock.adjust(Duration.seconds(1));
      }

      yield* Fiber.join(renewing);

      // The account client's deadline on one request is 15 seconds.
      assert.notEqual(leftAtEachSend.length, 0);
      assert.ok(
        leftAtEachSend.every((left) => left >= 15_000),
        String(leftAtEachSend),
      );
      assert.equal(subject.instance.snapshot.status, ACCOUNT_STATUS.SIGNED_IN);
    }),
);

it.effect(
  "a renewal whose token's grant is still unanswered sends it again past a refusal of the rotation still being written, so the account stays signed in",
  () =>
    Effect.gen(function* () {
      const clock = yield* Clock.Clock;
      // Room for the first send and none for its resend, until the app comes back to the foreground.
      let holdEndsAt = clock.currentTimeMillisUnsafe() + 20_500;
      let grants = 0;

      const subject = yield* manager({
        stored: STORED,
        client: refreshingClient(
          () => {
            grants += 1;

            // The first grant loses its connection while the service rotates.
            if (grants === 1)
              return Promise.reject(new TypeError("The network connection was lost."));

            // Better Auth marks the spent token revoked before it saves the answer it replays.
            if (grants === 2) {
              return Promise.resolve(
                jsonResponse(
                  { error: "invalid_grant", error_description: "invalid refresh token" },
                  400,
                ),
              );
            }

            return Promise.resolve(
              jsonResponse({ access_token: "access-1", refresh_token: "refresh-1" }),
            );
          },
          (request) =>
            request.headers.get("authorization") === "Bearer access-1"
              ? jsonResponse({ sub: STORED.id, email: STORED.email })
              : jsonResponse({ error: "invalid_token" }, HTTP_STATUS.UNAUTHORIZED),
        ),
        renewalWindow: {
          open: () => true,
          whileFinishing: (use) =>
            use(Effect.sync(() => Duration.millis(holdEndsAt - clock.currentTimeMillisUnsafe()))),
        },
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      const first = yield* Effect.forkChild(subject.instance.refresh());

      for (let second = 0; second < 5; second += 1) {
        yield* Effect.promise(() => turns(10));
        yield* TestClock.adjust(Duration.seconds(1));
      }

      yield* Fiber.join(first);

      // Back in the foreground, a refused call renews at once.
      holdEndsAt = Number.POSITIVE_INFINITY;
      const later = yield* Effect.forkChild(subject.instance.refresh());

      for (let second = 0; second < 5; second += 1) {
        yield* Effect.promise(() => turns(10));
        yield* TestClock.adjust(Duration.seconds(1));
      }

      yield* Fiber.join(later);

      assert.equal(subject.stored()?.refreshToken, "refresh-1");
      assert.equal(subject.instance.snapshot.status, ACCOUNT_STATUS.SIGNED_IN);
    }),
);

it.effect("a refresh records the service's id for an account stored without one", () =>
  Effect.gen(function* () {
    const { id: _id, ...withoutId } = STORED;
    const subject = yield* manager({ stored: withoutId });
    subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...withoutId });

    yield* subject.instance.refresh();

    assert.equal(subject.stored()?.id, STORED.id);
    const snapshot = subject.instance.snapshot;
    assert.equal(snapshot.status === ACCOUNT_STATUS.SIGNED_IN ? snapshot.id : undefined, STORED.id);
  }),
);

it.effect.each<readonly [label: string, tokenEndpoint: () => Response]>([
  [
    "a grant refused with invalid_grant",
    () =>
      jsonResponse({ error: "invalid_grant", error_description: "Refresh token was revoked" }, 400),
  ],
  // The grant answers, but the service refuses the token it just minted: a
  // sign-in whose session ran out, which once renewed on every call.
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

it.effect(
  "a renewal that signs out answers its caller before the sign-out's capability stop settles",
  () =>
    Effect.gen(function* () {
      // The stop waits on the renewal's caller, as `tasks.reset` waits on the
      // lock a Plans read holds while it renews.
      const callerDone = yield* Deferred.make<void>();

      const subject = yield* manager({
        stored: STORED,
        client: refreshingClient(() =>
          Promise.resolve(
            jsonResponse(
              { error: "invalid_grant", error_description: "Refresh token was revoked" },
              400,
            ),
          ),
        ),
        stopCapabilities: Deferred.await(callerDone),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      const changes = yield* subject.instance.changes;

      yield* subject.instance.renewOnce();
      yield* Deferred.succeed(callerDone, undefined);

      const settled = yield* Stream.runCollect(Stream.take(changes, 2));
      assert.deepEqual(
        settled.map((account) => account.status),
        [ACCOUNT_STATUS.SIGNED_OUT, ACCOUNT_STATUS.SIGNED_OUT],
      );
      assert.equal(subject.stored(), undefined);
    }),
);

/** Waits for the consent trip to have composed its authorization page. */
async function armed(authorizations: readonly unknown[]): Promise<void> {
  while (authorizations.length === 0) await new Promise((resolve) => setImmediate(resolve));
}

/** Answers the consent's own loopback as the browser would, with a code. */
function grantCode(authorizations: readonly { redirectUri: string; state: string }[]) {
  return Effect.gen(function* () {
    yield* Effect.promise(() => armed(authorizations));
    // SAFETY: `armed` returns only once the first authorization was composed.
    const { redirectUri, state } = authorizations[0] as { redirectUri: string; state: string };
    const callback = new URL(redirectUri);
    callback.searchParams.set("state", state);
    callback.searchParams.set("code", "auth-code");

    // The browser is handed on to the hand-off page rather than following it here.
    return yield* Effect.promise(() => fetch(callback, { redirect: "manual" }));
  });
}

/** Lets the event loop turn `count` times, long enough for a loopback round trip to land. */
async function turns(count: number): Promise<void> {
  for (let turn = 0; turn < count; turn += 1) await new Promise((resolve) => setImmediate(resolve));
}

it.effect(
  "a sign-in begun while a refused renewal's sign-out stops capabilities starts only after it",
  () =>
    Effect.gen(function* () {
      const refusing = refreshingClient(() =>
        Promise.resolve(
          jsonResponse(
            { error: "invalid_grant", error_description: "Refresh token was revoked" },
            400,
          ),
        ),
      );

      const released = yield* Deferred.make<void>();
      const order: string[] = [];

      const subject = yield* manager({
        stored: STORED,
        refresh: (token) => refusing.refresh(token),
        startCapabilities: Effect.sync(() => order.push("start")),
        stopCapabilities: Deferred.await(released).pipe(
          Effect.andThen(Effect.sync(() => order.push("stop"))),
        ),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      yield* subject.instance.renewOnce();

      const signingIn = yield* Effect.forkChild(
        subject.instance.beginSignIn(ACCOUNT_PROVIDER.GITHUB),
      );

      const granting = yield* Effect.forkChild(grantCode(subject.authorizations));
      // The stop is held until a sign-in that did not wait would have landed.
      yield* Effect.race(
        Fiber.join(signingIn),
        Effect.promise(() => turns(500)),
      );
      yield* Deferred.succeed(released, undefined);
      yield* Fiber.join(granting);
      yield* Fiber.join(signingIn);

      assert.equal(subject.instance.snapshot.status, ACCOUNT_STATUS.SIGNED_IN);
      assert.equal(subject.stored()?.refreshToken, "issued-refresh");
      assert.deepEqual(order, ["stop", "start"]);
    }),
);

it.effect("a sign-in canceled while a refused renewal's sign-out settles opens no browser", () =>
  Effect.gen(function* () {
    const refusing = refreshingClient(() =>
      Promise.resolve(
        jsonResponse(
          { error: "invalid_grant", error_description: "Refresh token was revoked" },
          400,
        ),
      ),
    );

    const released = yield* Deferred.make<void>();

    const subject = yield* manager({
      stored: STORED,
      refresh: (token) => refusing.refresh(token),
      stopCapabilities: Deferred.await(released),
    });

    subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
    yield* subject.instance.renewOnce();

    const signingIn = yield* Effect.forkChild(
      subject.instance.beginSignIn(ACCOUNT_PROVIDER.GITHUB),
    );

    yield* Effect.yieldNow;
    subject.instance.cancelSignIn();
    yield* Deferred.succeed(released, undefined);

    assert.equal((yield* Fiber.join(signingIn)).status, ACCOUNT_STATUS.SIGNED_OUT);
    assert.deepEqual(subject.authorizations, []);
    assert.deepEqual(subject.opened, []);
  }),
);

it.effect(
  "a cancel pressed while a sign-in waits on the sign-out also ends a sign-in again already open",
  () =>
    Effect.gen(function* () {
      const refusing = refreshingClient(() =>
        Promise.resolve(
          jsonResponse(
            { error: "invalid_grant", error_description: "Refresh token was revoked" },
            400,
          ),
        ),
      );

      const released = yield* Deferred.make<void>();

      const subject = yield* manager({
        stored: STORED,
        refresh: (token) => refusing.refresh(token),
        stopCapabilities: Deferred.await(released),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      const again = yield* Effect.forkChild(subject.instance.signInAgain(ACCOUNT_PROVIDER.GITHUB));
      yield* Effect.promise(() => armed(subject.authorizations));
      yield* subject.instance.renewOnce();

      const signingIn = yield* Effect.forkChild(
        subject.instance.beginSignIn(ACCOUNT_PROVIDER.GITHUB),
      );

      yield* Effect.yieldNow;
      subject.instance.cancelSignIn();
      yield* Deferred.succeed(released, undefined);

      assert.equal(yield* Fiber.join(again), false);
      assert.equal((yield* Fiber.join(signingIn)).status, ACCOUNT_STATUS.SIGNED_OUT);
      assert.equal(subject.authorizations.length, 1);
    }),
);

/** The hand-off page the sign-in sent the browser on to, read off its redirect. */
function handOffPage(response: Response): URL {
  assert.equal(response.status, 303);

  return new URL(response.headers.get("location") ?? "");
}

/** The hand-off page returning the plugin's code to the loopback, as it does on a transfer. */
function returnCode(page: URL, code = "session-code") {
  return Effect.promise(async () => {
    const back = new URL(page.searchParams.get("return_to") ?? "");
    back.searchParams.set("code", code);
    back.searchParams.set("state", page.searchParams.get("state") ?? "");

    return fetch(back);
  });
}

/** Waits for the session trip to have opened its hand-off page in the browser. */
async function openedPage(opened: readonly string[]): Promise<URL> {
  while (opened.length === 0) await new Promise((resolve) => setImmediate(resolve));

  // SAFETY: the loop returns only once a page was opened.
  return new URL(opened[0] as string);
}

function s256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

it.effect(
  "a sign-in sends the browser on to the hand-off page, and keeps the session it hands back beside the tokens",
  () =>
    Effect.gen(function* () {
      const subject = yield* manager({});

      const signingIn = yield* Effect.forkChild(
        subject.instance.beginSignIn(ACCOUNT_PROVIDER.GITHUB),
      );

      const page = handOffPage(yield* grantCode(subject.authorizations));
      assert.equal((yield* Fiber.join(signingIn)).status, ACCOUNT_STATUS.SIGNED_IN);
      assert.equal(page.origin + page.pathname, "https://example.com/desktop-session");
      assert.equal(new URL(page.searchParams.get("return_to") ?? "").hostname, "127.0.0.1");

      const landed = yield* returnCode(page);

      assert.equal(landed.status, 200);
      assert.equal(subject.stored()?.sessionToken, "signed-session");
      assert.equal(subject.stored()?.refreshToken, "issued-refresh");
      const [exchanged] = subject.sessionExchanges;
      assert.equal(exchanged?.code, "session-code");
      assert.equal(exchanged?.state, page.searchParams.get("state"));
      assert.equal(s256(exchanged?.codeVerifier ?? ""), page.searchParams.get("code_challenge"));
      // One tab for the whole sign-in: the hand-off page rode the sign-in's redirect.
      assert.equal(subject.opened.length, 1);
      assert.equal(new URL(subject.opened[0] ?? "").origin, "https://accounts.example");
    }),
);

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

/**
 * The account service as a deletion refused under a session it no longer
 * takes meets it: the first delete answered 401, as after a deletion whose
 * answer was lost or a session that lapsed, every later one deleting, and
 * the identity read answered by `identity`. Each delete's session is kept.
 */
function refusingService(identity: () => Response) {
  const deletedUnder: string[] = [];

  const client = new AccountClient({
    baseUrl: "https://accounts.example",
    clientId: "client",
    httpClient: fakeHttpClientLayer((url, init) => {
      if (url.endsWith("/oauth2/userinfo")) return identity();
      deletedUnder.push(new Headers(init.headers).get("authorization") ?? "");

      return deletedUnder.length === 1
        ? jsonResponse({}, HTTP_STATUS.UNAUTHORIZED)
        : jsonResponse({ success: true });
    }),
  });

  return { client, deletedUnder };
}

it.effect(
  "a deletion refused under a session the service no longer takes, for an account the service says is gone, signs out and opens no sign-in",
  () =>
    Effect.gen(function* () {
      const service = refusingService(() =>
        jsonResponse({ error: "invalid_request", error_description: "user not found" }, 400),
      );

      const subject = yield* manager({
        stored: { ...STORED, sessionToken: "signed-session" },
        deleteUser: (token) => service.client.deleteUser(token),
        userInfo: (token, provider) => service.client.userInfo(token, provider),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });

      const account = yield* subject.instance.deleteEverywhere();

      assert.equal(account.status, ACCOUNT_STATUS.SIGNED_OUT);
      assert.equal(subject.stored(), undefined);
      assert.deepEqual(subject.opened, []);
    }),
);

it.effect(
  "a deletion refused under a session the service no longer takes, where the account cannot be looked for, is unconfirmed, keeps the account, and opens no sign-in",
  () =>
    Effect.gen(function* () {
      const service = refusingService(() => {
        throw new TypeError("fetch failed");
      });

      const subject = yield* manager({
        stored: { ...STORED, sessionToken: "signed-session" },
        deleteUser: (token) => service.client.deleteUser(token),
        userInfo: (token, provider) => service.client.userInfo(token, provider),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });

      const refused = yield* Effect.flip(subject.instance.deleteEverywhere());

      assert.equal(refused._tag, "DeletionUnconfirmed");
      assert.deepEqual(subject.stored(), { ...STORED, sessionToken: "signed-session" });
      assert.deepEqual(subject.opened, []);
    }),
);

it.effect(
  "a deletion refused under a session the service no longer takes, for an account that still stands, is asked again under a fresh session",
  () =>
    Effect.gen(function* () {
      const service = refusingService(() =>
        jsonResponse({ sub: STORED.id ?? "", email: STORED.email }),
      );

      const subject = yield* manager({
        stored: { ...STORED, sessionToken: "lapsed-session" },
        deleteUser: (token) => service.client.deleteUser(token),
        userInfo: (token, provider) => service.client.userInfo(token, provider),
      });

      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      const asked = yield* Effect.forkChild(subject.instance.deleteEverywhere());

      yield* returnCode(yield* Effect.promise(() => openedPage(subject.opened)));
      const account = yield* Fiber.join(asked);

      assert.equal(account.status, ACCOUNT_STATUS.SIGNED_OUT);
      assert.deepEqual(service.deletedUnder, ["Bearer lapsed-session", "Bearer signed-session"]);
    }),
);

it.effect("an account signed in without a session asks for one through the hand-off page", () =>
  Effect.gen(function* () {
    const subject = yield* manager({ stored: STORED });
    subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
    const asked = yield* Effect.forkChild(subject.instance.obtainSession());

    const page = yield* Effect.promise(() => openedPage(subject.opened));
    yield* returnCode(page);

    assert.equal(yield* Fiber.join(asked), true);
    assert.equal(page.pathname, "/desktop-session");
    assert.deepEqual(subject.stored(), { ...STORED, sessionToken: "signed-session" });
  }),
);

it.effect("signed out, there is no session to ask for and no page opens", () =>
  Effect.gen(function* () {
    const subject = yield* manager({});

    assert.equal(yield* subject.instance.obtainSession(), false);
    assert.deepEqual(subject.opened, []);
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

it.effect(
  "a sign-in again over an account holding a session keeps it, and ends on the sign-in's card",
  () =>
    Effect.gen(function* () {
      const subject = yield* manager({ stored: { ...STORED, sessionToken: "standing-session" } });
      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });

      const pending = yield* Effect.forkChild(
        subject.instance.signInAgain(ACCOUNT_PROVIDER.GITHUB),
      );

      const landed = yield* grantCode(subject.authorizations);

      assert.equal(landed.status, 200);
      assert.equal(yield* Fiber.join(pending), true);
      assert.equal(subject.stored()?.sessionToken, "standing-session");
      assert.equal(subject.stored()?.refreshToken, "issued-refresh");
    }),
);

it.effect(
  "a sign-in again withdrawn midway leaves the standing session signed in and working",
  () =>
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

      const pending = yield* Effect.forkChild(
        subject.instance.signInAgain(ACCOUNT_PROVIDER.GITHUB),
      );

      yield* Effect.promise(() => armed(subject.authorizations));

      subject.instance.cancelSignIn();
      assert.equal(yield* Fiber.join(pending), false);
      assert.equal(subject.instance.snapshot.status, ACCOUNT_STATUS.SIGNED_IN);
      assert.deepEqual(subject.stored(), STORED);
      assert.deepEqual(revoked, []);
      // The session still renews as it did before the trip began.
      yield* subject.instance.renewOnce();
      assert.equal(subject.stored()?.refreshToken, "new-refresh");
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
    // Never signed out on the way, so nothing the session carried was closed.
    assert.equal(subject.events.includes("stop"), false);
  }),
);

it.effect("a sign-in again the account refuses fails and leaves the standing session", () =>
  Effect.gen(function* () {
    const subject = yield* manager({
      stored: STORED,
      exchangeCode: () => Effect.fail(new Error("Account refused the exchange")),
    });

    subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });

    const refused = yield* Effect.forkChild(
      Effect.exit(subject.instance.signInAgain(ACCOUNT_PROVIDER.GITHUB)),
    );

    yield* grantCode(subject.authorizations);

    assert.equal(Exit.isFailure(yield* Fiber.join(refused)), true);
    assert.equal(subject.instance.snapshot.status, ACCOUNT_STATUS.SIGNED_IN);
    assert.deepEqual(subject.stored(), STORED);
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

it.effect(
  "an ask to sign in again through another provider while one runs answers no rather than joining it",
  () =>
    Effect.gen(function* () {
      const subject = yield* manager({ stored: STORED });
      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
      const github = yield* Effect.forkChild(subject.instance.signInAgain(ACCOUNT_PROVIDER.GITHUB));
      yield* Effect.promise(() => armed(subject.authorizations));

      assert.equal(yield* subject.instance.signInAgain(ACCOUNT_PROVIDER.GOOGLE), false);
      yield* grantCode(subject.authorizations);
      assert.equal(yield* Fiber.join(github), true);
    }),
);

it.effect(
  "an account stored before it named an id takes a session for its own address, and the session's id with it",
  () =>
    Effect.gen(function* () {
      const { id: _id, ...unnamed } = STORED;
      const subject = yield* manager({ stored: unnamed });
      subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...unnamed });
      const asked = yield* Effect.forkChild(subject.instance.obtainSession());

      yield* returnCode(yield* Effect.promise(() => openedPage(subject.opened)));

      assert.equal(yield* Fiber.join(asked), true);
      assert.deepEqual(subject.stored(), { ...STORED, sessionToken: "signed-session" });
      assert.deepEqual(subject.endedSessions, []);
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

it.effect("a sign-out ends a sign-in again still open, which answers no", () =>
  Effect.gen(function* () {
    const subject = yield* manager({ stored: STORED });
    subject.instance.initialize({ status: ACCOUNT_STATUS.SIGNED_IN, ...STORED });
    const again = yield* Effect.forkChild(subject.instance.signInAgain(ACCOUNT_PROVIDER.GITHUB));
    yield* Effect.promise(() => armed(subject.authorizations));

    yield* subject.instance.signOut();

    // A trip left open would wait out the loopback's timeout, so a few turns stand in for it.
    const answered = yield* Effect.race(
      Fiber.join(again),
      Effect.as(
        Effect.promise(() => turns(500)),
        "still open",
      ),
    );

    assert.equal(answered, false);
  }),
);
