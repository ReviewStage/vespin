// @vitest-environment jsdom
import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { accountCall, HOSTED_SERVICE_PATH } from "@repo/features";
import { runModeFor } from "@repo/host";
import {
  AccountSource,
  type AccountSourceHost,
  type CookieSessionDoor,
  cookieAccountSourceLayer,
} from "@repo/host/effect";
import { HTTP_METHOD } from "@repo/wire";
import { HTTP_STATUS, jsonResponse } from "@repo/wire/testing";
import { Effect, Layer, Stream } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { afterEach, test, vi } from "vitest";

const SESSION_URL = new URL("/api/auth/get-session", location.origin);

const EARLY_BODY = '{"asked":"early"}';

const LATER_BODY = '{"asked":"later"}';

const BOOT_SLOT = "vespinBootSession";

const SIGNED_IN = {
  session: { id: "session-1", impersonatedBy: null },
  user: { id: "user-1", email: "dev@example.com", name: "Dev", lastLoginMethod: "github" },
} as const;

interface Service {
  signedIn: boolean;
}

const DOOR: CookieSessionDoor = {
  currentAddress: Effect.succeed("/acme/tasks"),
  navigate: () => Effect.void,
  returnedFromSignIn: Effect.succeed(false),
  revisits: Stream.empty,
};

const HOST: AccountSourceHost = {
  store: {
    readAccount: () => Effect.die("the cookie source reads no stored account"),
    accountToRevoke: () => Effect.die("the cookie source reads no stored account"),
    setAccount: () => Effect.die("the cookie source stores no account"),
    clearAccount: () => Effect.succeed({ status: ACCOUNT_STATUS.SIGNED_OUT } as const),
    accountSnapshot: () => Effect.die("the cookie source reads no stored account"),
    settleSessionAccount: () => Effect.void,
  },
  accountBaseUrl: `${location.origin}/api/auth`,
  hostedServiceBaseUrl: location.origin,
  runMode: runModeFor({ capture: false, fixture: false }),
  report: () => undefined,
  openExternal: async () => undefined,
  startCapabilities: Effect.void,
  stopCapabilities: Effect.void,
  closeKept: Effect.void,
};

function serviceAnswer(service: Service, input: RequestInfo | URL): Response {
  const path = new URL(String(input)).pathname;

  if (path === SESSION_URL.pathname) return jsonResponse(service.signedIn ? SIGNED_IN : null);

  if (path === HOSTED_SERVICE_PATH.ACCOUNT_ACCESS)
    return service.signedIn
      ? jsonResponse({ admin: false })
      : jsonResponse({}, HTTP_STATUS.UNAUTHORIZED);

  return new Response(null, { status: 204 });
}

function bootAskedWhile(service: Service) {
  Object.defineProperty(window, BOOT_SLOT, {
    value: {
      answer: Promise.resolve(serviceAnswer(service, SESSION_URL)),
      controller: new AbortController(),
    },
    configurable: true,
  });

  const network = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input) => serviceAnswer(service, input));

  const sessionReads = () =>
    network.mock.calls.filter(([input]) => new URL(String(input)).pathname === SESSION_URL.pathname)
      .length;

  return { sessionReads };
}

const tabAccount = Effect.gen(function* () {
  const { askSessionEarly, fetchTakingEarlySession } = yield* Effect.promise(
    () => import("../src/app/early-session"),
  );

  askSessionEarly();

  const tabHttp = Layer.provide(
    FetchHttpClient.layer,
    Layer.succeed(FetchHttpClient.Fetch, fetchTakingEarlySession),
  );

  const session = yield* Effect.gen(function* () {
    const source = yield* AccountSource;

    return yield* source.open(HOST);
  }).pipe(Effect.provide(Layer.provide(cookieAccountSourceLayer(DOOR), tabHttp)));

  yield* session.initialize;

  return { session, tabHttp };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

async function earlySessionOver(early: typeof fetch) {
  const network = vi.spyOn(globalThis, "fetch").mockImplementationOnce(early);
  const { askSessionEarly, fetchTakingEarlySession } = await import("../src/app/early-session");

  askSessionEarly();
  network.mockImplementation(async (_input, init) => {
    init?.signal?.throwIfAborted();

    return new Response(LATER_BODY);
  });

  return { fetchTakingEarlySession };
}

test("the tab's first session read takes the answer asked at boot, and every later read asks again", async () => {
  const { fetchTakingEarlySession } = await earlySessionOver(async () => new Response(EARLY_BODY));

  const first = await fetchTakingEarlySession(SESSION_URL, { method: "GET" });
  const second = await fetchTakingEarlySession(SESSION_URL, { method: "GET" });

  assert.equal(await first.text(), EARLY_BODY);
  assert.equal(await second.text(), LATER_BODY);
});

test("a boot ask that failed leaves the first read to ask the network", async () => {
  const { fetchTakingEarlySession } = await earlySessionOver(async () => {
    throw new TypeError("Failed to fetch");
  });

  const first = await fetchTakingEarlySession(SESSION_URL, { method: "GET" });

  assert.equal(await first.text(), LATER_BODY);
});

test("a first read its caller cancels ends the boot ask with the caller's reason", async () => {
  let bootAsk: Promise<Response> | undefined;

  const { fetchTakingEarlySession } = await earlySessionOver((_input, init) => {
    bootAsk = new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    });

    return bootAsk;
  });

  const caller = new AbortController();
  const reason = new Error("left the page");

  const first = fetchTakingEarlySession(SESSION_URL, { method: "GET", signal: caller.signal });

  caller.abort(reason);

  await assert.rejects(first, reason);
  assert.ok(bootAsk);
  await assert.rejects(bootAsk, reason);
});

test("a first read its caller canceled before asking leaves the boot answer to the next read", async () => {
  const { fetchTakingEarlySession } = await earlySessionOver(async () => new Response(EARLY_BODY));
  const caller = new AbortController();
  const reason = new Error("left the page");

  caller.abort(reason);

  await assert.rejects(
    fetchTakingEarlySession(SESSION_URL, { method: "GET", signal: caller.signal }),
    reason,
  );

  const next = await fetchTakingEarlySession(SESSION_URL, { method: "GET" });

  assert.equal(await next.text(), EARLY_BODY);
});

it.effect(
  "a signed-out landing stands signed out on the boot script's answer, which the page then no longer holds",
  () =>
    Effect.gen(function* () {
      const { sessionReads } = bootAskedWhile({ signedIn: false });
      const { session } = yield* tabAccount;

      assert.deepEqual(session.snapshot(), { status: ACCOUNT_STATUS.SIGNED_OUT });
      assert.equal(sessionReads(), 0);
      assert.equal(BOOT_SLOT in window, false);
    }).pipe(Effect.scoped),
);

it.effect(
  "a signed-in boot reads the session only through the boot script's ask, past the launch reread and the first confirmation",
  () =>
    Effect.gen(function* () {
      const { sessionReads } = bootAskedWhile({ signedIn: true });
      const { session } = yield* tabAccount;

      yield* session.refreshOnce();
      yield* session.confirmAccount?.() ?? Effect.void;

      assert.equal(session.snapshot().status, ACCOUNT_STATUS.SIGNED_IN);
      assert.equal(sessionReads(), 0);
    }).pipe(Effect.scoped),
);

it.effect(
  "a session that expired after the boot script asked signs out once a hosted call is refused",
  () =>
    Effect.gen(function* () {
      const service = { signedIn: true };
      const { sessionReads } = bootAskedWhile(service);
      const { session, tabHttp } = yield* tabAccount;

      assert.equal(session.snapshot().status, ACCOUNT_STATUS.SIGNED_IN);
      service.signedIn = false;

      const call = accountCall({ baseUrl: location.origin, credential: session.credential });

      yield* Effect.provide(
        call.send({ method: HTTP_METHOD.GET, path: HOSTED_SERVICE_PATH.ACCOUNT_ACCESS }),
        tabHttp,
      );

      assert.deepEqual(session.snapshot(), { status: ACCOUNT_STATUS.SIGNED_OUT });
      assert.equal(sessionReads(), 1);
    }).pipe(Effect.scoped),
);
