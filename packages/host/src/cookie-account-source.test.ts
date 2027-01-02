import assert from "node:assert/strict";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { describe, it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { accountCall, CALL_FAULT, HOSTED_SERVICE_PATH } from "@repo/features";
import { AUTH_EVENT, type AuthEvent, FORCED_SIGN_OUT_REASON } from "@repo/features/auth-watch";
import { LINK_OPEN } from "@repo/features/link-open";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { HTTP_METHOD } from "@repo/wire";
import {
  HTTP_STATUS,
  jsonResponse,
  type RecordedRequest,
  recordingHttpClient,
} from "@repo/wire/testing";
import { Duration, Effect, Fiber, Layer, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { TestClock } from "effect/testing";
import type { AccountSourceHost } from "./account-source.js";
import { type CookieSessionDoor, cookieAccountSourceLayer } from "./cookie-account-source.js";
import { AccountSource } from "./effect/seams.js";
import { runModeFor } from "./run-mode.js";
import { SettingsStore } from "./settings-store.js";

const ORIGIN = "https://app.example.test";
const ACCOUNT_BASE_URL = `${ORIGIN}/api/auth`;

const HOSTED_ROUTE = HOSTED_SERVICE_PATH.ACCOUNT_ACCESS;

const USER = {
  id: "user-1",
  email: "dev@example.com",
  name: "Dev",
  image: "https://avatars.githubusercontent.com/u/1?v=4",
  lastLoginMethod: ACCOUNT_PROVIDER.GITHUB,
} as const;

interface ServiceState {
  user: Record<string, string> | undefined;
  outages: number;
}

function respond(state: ServiceState, request: Pick<RecordedRequest, "pathname">): Response {
  switch (request.pathname) {
    case "/api/auth/get-session": {
      if (state.outages > 0) {
        state.outages -= 1;

        return new Response(null, { status: 503 });
      }

      return jsonResponse(
        state.user
          ? {
              session: { id: "session-1", impersonatedBy: null },
              user: state.user,
            }
          : null,
      );
    }

    case "/api/auth/sign-out":
      state.user = undefined;

      return jsonResponse({ success: true });
    case HOSTED_ROUTE:
      return state.user
        ? jsonResponse({ admin: false })
        : jsonResponse({}, HTTP_STATUS.UNAUTHORIZED);
    default:
      return new Response(null, { status: 204 });
  }
}

function scene(initial: Partial<ServiceState> = {}) {
  const state: ServiceState = {
    user: { ...USER },
    outages: 0,
    ...initial,
  };

  const service = recordingHttpClient((request) => respond(state, request));
  const gate: string[] = [];
  const authHeard: AuthEvent[] = [];

  const door: CookieSessionDoor = {
    currentAddress: Effect.succeed("/plan/task-1?tab=inbox"),
    navigate: () => Effect.void,
    returnedFromSignIn: Effect.succeed(false),
    revisits: Stream.empty,
  };

  const host: AccountSourceHost = {
    store: {
      readAccount: () => Effect.die("the cookie source reads no stored account"),
      setAccount: () => Effect.die("the cookie source stores no account"),
      clearAccount: () =>
        Effect.sync(() => {
          gate.push("forget");

          return { status: ACCOUNT_STATUS.SIGNED_OUT } as const;
        }),
      accountSnapshot: () => Effect.die("the cookie source reads no stored account"),
      settleSessionAccount: (email) => Effect.sync(() => void gate.push(`settle ${email}`)),
    },
    accountBaseUrl: ACCOUNT_BASE_URL,
    hostedServiceBaseUrl: ORIGIN,
    runMode: runModeFor({ capture: false, fixture: false }),
    report: () => undefined,
    openExternal: async () => undefined,
    startCapabilities: Effect.sync(() => void gate.push("open")),
    stopCapabilities: Effect.sync(() => void gate.push("close")),
    watchAuth: (event) => void authHeard.push(event),
  };

  const open = Effect.gen(function* () {
    const source = yield* AccountSource;
    assert.equal(source.tokenCipher, undefined);

    return yield* source.open(host);
  }).pipe(Effect.provide(Layer.provide(cookieAccountSourceLayer(door), service.layer)));

  const sent = (pathname: string) =>
    service.requests.filter((request) => request.pathname === pathname);

  return { state, service, gate, authHeard, open, sent };
}

describe("the cookie account source", () => {
  it.effect("signs out on the service and stands signed out, which is no forced sign-out", () =>
    Effect.gen(function* () {
      const { open, sent, gate, authHeard } = scene();
      const session = yield* open;
      yield* session.initialize;

      const account = yield* session.signOut();

      assert.deepEqual(account, { status: ACCOUNT_STATUS.SIGNED_OUT });
      assert.deepEqual(session.snapshot(), account);
      assert.equal(sent("/api/auth/sign-out")[0]?.method, HTTP_METHOD.POST);
      assert.deepEqual(gate.slice(1), ["forget", "close"]);
      assert.deepEqual(authHeard, []);
      assert.equal(yield* session.token.readAccountKey?.() ?? Effect.void, undefined);
    }).pipe(Effect.scoped),
  );

  it.effect("signs out once a hosted call is refused and the session is gone, telling why", () =>
    Effect.gen(function* () {
      const { open, state, service, sent, authHeard } = scene();
      const session = yield* open;
      yield* session.initialize;
      const call = accountCall({ baseUrl: ORIGIN, credential: session.credential });

      state.user = undefined;

      const answer = yield* Effect.provide(
        call.send({ method: HTTP_METHOD.GET, path: HOSTED_ROUTE }),
        service.layer,
      );

      assert.ok("response" in answer);
      assert.equal(answer.response.status, HTTP_STATUS.UNAUTHORIZED);
      assert.deepEqual(session.snapshot(), { status: ACCOUNT_STATUS.SIGNED_OUT });
      assert.deepEqual(authHeard, [
        { kind: AUTH_EVENT.FORCED_SIGN_OUT, reason: FORCED_SIGN_OUT_REASON.SESSION_ENDED },
      ]);
      assert.equal(sent("/api/auth/get-session").length, 2);
      assert.equal(sent(HOSTED_ROUTE).length, 1);
      assert.ok(service.requests.every((request) => request.authorization === undefined));
    }).pipe(Effect.scoped),
  );

  it.effect("sends no hosted call while no one is signed in, answering it as no credential", () =>
    Effect.gen(function* () {
      const { open, service, sent } = scene({ user: undefined });
      const session = yield* open;
      yield* session.initialize;
      const call = accountCall({ baseUrl: ORIGIN, credential: session.credential });

      const answer = yield* Effect.provide(
        call.send({ method: HTTP_METHOD.GET, path: HOSTED_ROUTE }),
        service.layer,
      );

      assert.deepEqual(answer, { fault: CALL_FAULT.NO_CREDENTIAL });
      assert.deepEqual(sent(HOSTED_ROUTE), []);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "a boot reads the session once: its launch read stands for the launch reread and the first confirmation",
    () =>
      Effect.gen(function* () {
        const { open, sent } = scene();
        const session = yield* open;
        yield* session.initialize;

        yield* session.refreshOnce();
        yield* session.confirmAccount?.() ?? Effect.void;

        assert.equal(session.snapshot().status, ACCOUNT_STATUS.SIGNED_IN);
        assert.equal(sent("/api/auth/get-session").length, 1);
      }).pipe(Effect.scoped),
  );

  it.effect("a launch read the service failed is read again until it answers", () =>
    Effect.gen(function* () {
      const { open, sent } = scene({ outages: 2 });
      const session = yield* open;
      yield* session.initialize;

      assert.deepEqual(session.snapshot(), { status: ACCOUNT_STATUS.SIGNED_OUT });

      const reread = yield* Effect.forkChild(session.refreshOnce());
      yield* TestClock.adjust(Duration.seconds(1));
      yield* Fiber.join(reread);

      assert.equal(session.snapshot().status, ACCOUNT_STATUS.SIGNED_IN);
      assert.equal(sent("/api/auth/get-session").length, 3);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "a confirmation after the account changed asks the service again, never the launch read",
    () =>
      Effect.gen(function* () {
        const { open, state, gate, sent } = scene();
        const session = yield* open;
        yield* session.initialize;

        state.user = { ...USER, id: "user-2", email: "other@example.com" };
        yield* session.token.refreshAccount();
        yield* Effect.yieldNow.pipe(Effect.repeat({ until: () => gate.length === 5 }));
        const readsBefore = sent("/api/auth/get-session").length;

        yield* session.confirmAccount?.() ?? Effect.void;

        assert.equal(sent("/api/auth/get-session").length, readsBefore + 1);
      }).pipe(Effect.scoped),
  );

  it.effect("closes the gate for one person before opening it for another", () =>
    Effect.gen(function* () {
      const { open, state, gate } = scene();
      const session = yield* open;
      yield* session.initialize;

      state.user = { ...USER, id: "user-2", email: "other@example.com" };
      yield* session.token.refreshAccount();
      yield* Effect.yieldNow.pipe(Effect.repeat({ until: () => gate.length === 5 }));

      const account = session.snapshot();
      assert.equal(account.status === ACCOUNT_STATUS.SIGNED_IN && account.id, "user-2");
      assert.deepEqual(gate.slice(1), ["forget", "close", "settle other@example.com", "open"]);
    }).pipe(Effect.scoped),
  );
});

interface SignedIn {
  email: string | undefined;
}

describe("a settings store that keeps no account of its own", () => {
  const ADA = "ada@example.com";
  const BOB = "bob@example.com";

  const storeOver = (directory: string, signedIn: SignedIn) =>
    Effect.gen(function* () {
      return new SettingsStore({
        directory: () => directory,
        cipher: undefined,
        sessionAccountEmail: () => Effect.sync(() => signedIn.email),
        fileSystem: yield* FileSystem.FileSystem,
        path: yield* Path.Path,
      });
    });

  it.effect(
    "drops the preferences kept for an account once another is signed in, or it leaves",
    () =>
      Effect.gen(function* () {
        const directory = yield* temporaryDirectoryScoped("cookie-store-");
        const signedIn: SignedIn = { email: ADA };
        const store = yield* storeOver(directory, signedIn);
        yield* store.set("linkOpen", LINK_OPEN.MAC_APP);
        yield* store.setAccountPreferencesSyncBaseline(ADA, { linkOpen: LINK_OPEN.MAC_APP });

        yield* store.settleSessionAccount(ADA);
        assert.deepEqual(yield* store.accountPreferences(), { linkOpen: LINK_OPEN.MAC_APP });

        signedIn.email = BOB;
        yield* store.settleSessionAccount(BOB);
        assert.deepEqual(yield* store.accountPreferences(), {});

        yield* store.set("linkOpen", LINK_OPEN.BROWSER);
        yield* store.clearAccount();
        assert.deepEqual(yield* store.accountPreferences(), {});
      }).pipe(Effect.orDie, Effect.provide([NodeFileSystem.layer, NodePath.layer])),
  );
});
