// cookie-account-source.test.ts -- a browser tab's account over the service's cookie session: read, signed into, signed out of, switched, lost on a refused call, recovered after a launch blip, and what settings key on.
import assert from "node:assert/strict";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { describe, it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { accountCall, CALL_FAULT, HOSTED_SERVICE_PATH } from "@repo/features";
import { LINK_OPEN } from "@repo/features/link-open";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { HTTP_METHOD } from "@repo/wire";
import {
  HTTP_STATUS,
  jsonResponse,
  type RecordedRequest,
  recordingHttpClient,
} from "@repo/wire/testing";
import { Effect, Layer, Queue, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type { AccountSourceHost } from "./account-source.js";
import { type CookieSessionDoor, cookieAccountSourceLayer } from "./cookie-account-source.js";
import { AccountSource } from "./effect/seams.js";
import { runModeFor } from "./run-mode.js";
import { SettingsStore } from "./settings-store.js";

/**
 * The cookie source over a scripted service on the tab's own origin. A
 * synthetic account throughout; no request carries an `Authorization`,
 * since the cookie is the browser's and rides the request on its own.
 */

const ORIGIN = "https://app.example.test";
const ACCOUNT_BASE_URL = `${ORIGIN}/api/auth`;
const PROVIDER_CONSENT = "https://github.com/login/oauth/authorize?state=state-1";

/** A hosted route the account reaches, which refuses a request with no session behind it. */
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
  /** The admin whose sign-in as the user the session is, where it is one. */
  impersonatedBy?: string;
  /** How many session reads answer as an outage before the service answers again. */
  outages: number;
  experiments: Record<string, boolean>;
  /** The preferences the account saved, and when; none for an account that saved none. */
  preferences: Record<string, string>;
  updatedAt?: number;
  /** Where the account's app links open, a part of its own; none where it never chose. */
  linkOpen?: string;
  /** Whether the service's sign-out is unreachable. */
  signOutDown?: boolean;
  /** Holds the next session read's answer, as it stood when asked, until this settles. */
  heldRead?: Promise<void> | undefined;
  /** Holds the next social sign-in's answer until this settles. */
  heldSignIn?: Promise<void> | undefined;
}

/** The service's routes over `state`, answered as Better Auth and our routes answer them. */
function respond(
  state: ServiceState,
  request: Pick<RecordedRequest, "method" | "pathname" | "body">,
): Response | Promise<Response> {
  switch (request.pathname) {
    case "/api/auth/get-session": {
      if (state.outages > 0) {
        state.outages -= 1;

        return new Response(null, { status: 503 });
      }

      const answer = jsonResponse(
        state.user
          ? {
              session: { id: "session-1", impersonatedBy: state.impersonatedBy ?? null },
              user: state.user,
            }
          : null,
      );

      const held = state.heldRead;
      state.heldRead = undefined;

      return held === undefined ? answer : held.then(() => answer);
    }

    case "/api/auth/sign-in/social": {
      const answer = jsonResponse({ url: PROVIDER_CONSENT, redirect: true });
      const held = state.heldSignIn;
      state.heldSignIn = undefined;

      return held === undefined ? answer : held.then(() => answer);
    }

    case "/api/auth/link-social":
      return jsonResponse({ url: PROVIDER_CONSENT, redirect: true });
    case "/api/auth/sign-out":
      if (state.signOutDown) return new Response(null, { status: 503 });
      state.user = undefined;

      return jsonResponse({ success: true });
    case "/api/auth/delete-user":
      state.user = undefined;

      return jsonResponse({ success: true, message: "User deleted" });
    case HOSTED_SERVICE_PATH.ACCOUNT_PREFERENCES:
      if (request.method === HTTP_METHOD.PUT) {
        const body = JSON.parse(request.body ?? "{}");
        state.experiments = { ...state.experiments, ...body.experiments };

        if (body.preferences) {
          state.preferences = body.preferences;
          state.updatedAt = 2;
        }

        if (body.linkOpen) state.linkOpen = body.linkOpen;
      }

      return jsonResponse({
        preferences: state.preferences,
        experiments: state.experiments,
        ...(state.updatedAt === undefined ? undefined : { updatedAt: state.updatedAt }),
        ...(state.linkOpen === undefined ? undefined : { linkOpen: state.linkOpen }),
      });
    case HOSTED_SERVICE_PATH.EVENTS:
      return jsonResponse({}, state.user ? HTTP_STATUS.OK : HTTP_STATUS.UNAUTHORIZED);
    case HOSTED_ROUTE:
      return state.user
        ? jsonResponse({ admin: false })
        : jsonResponse({}, HTTP_STATUS.UNAUTHORIZED);
    default:
      return new Response(null, { status: 204 });
  }
}

/** A scripted service, the tab's door, and what the account gate was asked to do. */
function scene(initial: Partial<ServiceState> = {}) {
  const state: ServiceState = {
    user: { ...USER },
    outages: 0,
    experiments: {},
    preferences: {},
    ...initial,
  };

  const service = recordingHttpClient((request) => respond(state, request));
  const navigated: string[] = [];
  const gate: string[] = [];
  /** Held open where a test wants the gate's opening still under way. */
  let opening: Effect.Effect<void> = Effect.void;
  /** Held open where a test wants the gate's closing still under way. */
  let closing: Effect.Effect<void> = Effect.void;
  /** Held open where a test wants a departure's settings still being dropped. */
  let forgetting: Effect.Effect<void> = Effect.void;
  let revisitQueue: Queue.Queue<void> | undefined;

  const revisits = Effect.gen(function* () {
    revisitQueue ??= yield* Queue.unbounded<void>();

    return revisitQueue;
  });

  const door: CookieSessionDoor = {
    currentAddress: () => "/plan/task-1?tab=inbox",
    navigate: (url) => Effect.sync(() => void navigated.push(url)),
    returnedFromSignIn: Effect.succeed(false),
    revisits: Stream.unwrap(Effect.map(revisits, Stream.fromQueue)),
  };

  /** The person coming back to the tab. */
  const revisit = Effect.flatMap(revisits, (queue) => Queue.offer(queue, undefined));

  const host: AccountSourceHost = {
    // The cookie source keeps no account in the settings file, so it never reads one.
    store: {
      readAccount: () => Effect.die("the cookie source reads no stored account"),
      setAccount: () => Effect.die("the cookie source stores no account"),
      // A departure drops what the settings kept for the account.
      clearAccount: () =>
        Effect.suspend(() => forgetting).pipe(
          Effect.andThen(
            Effect.sync(() => {
              gate.push("forget");

              return { status: ACCOUNT_STATUS.SIGNED_OUT } as const;
            }),
          ),
        ),
      accountSnapshot: () => Effect.die("the cookie source reads no stored account"),
      // An arrival settles the settings on whoever arrives.
      settleSessionAccount: (email) => Effect.sync(() => void gate.push(`settle ${email}`)),
    },
    accountBaseUrl: ACCOUNT_BASE_URL,
    hostedServiceBaseUrl: ORIGIN,
    runMode: runModeFor({ capture: false, fixture: false }),
    report: () => undefined,
    openExternal: async () => undefined,
    startCapabilities: Effect.suspend(() => opening).pipe(
      Effect.andThen(Effect.sync(() => void gate.push("open"))),
    ),
    stopCapabilities: Effect.suspend(() => closing).pipe(
      Effect.andThen(Effect.sync(() => void gate.push("close"))),
    ),
  };

  const open = Effect.gen(function* () {
    const source = yield* AccountSource;
    assert.equal(source.tokenCipher, undefined);

    return yield* source.open(host);
  }).pipe(Effect.provide(Layer.provide(cookieAccountSourceLayer(door), service.layer)));

  const sent = (pathname: string) =>
    service.requests.filter((request) => request.pathname === pathname);

  const holdOpening = (until: Effect.Effect<void>) => {
    opening = until;
  };

  const holdClosing = (until: Effect.Effect<void>) => {
    closing = until;
  };

  const holdForgetting = (until: Effect.Effect<void>) => {
    forgetting = until;
  };

  return {
    state,
    service,
    navigated,
    gate,
    open,
    sent,
    holdOpening,
    holdClosing,
    holdForgetting,
    revisit,
  };
}

describe("the cookie account source", () => {
  it.effect("is signed in as the user get-session names", () =>
    Effect.gen(function* () {
      const { open, service, gate } = scene();
      const session = yield* open;

      const account = yield* session.initialize;

      assert.deepEqual(account, {
        status: ACCOUNT_STATUS.SIGNED_IN,
        id: USER.id,
        email: USER.email,
        name: USER.name,
        pictureUrl: USER.image,
        provider: ACCOUNT_PROVIDER.GITHUB,
      });
      assert.deepEqual(session.snapshot(), account);
      assert.deepEqual(gate, [`settle ${USER.email}`]);
      assert.equal(yield* session.token.readAccessToken(), undefined);
      assert.equal(yield* session.token.readAccountKey?.() ?? Effect.void, USER.email);
      assert.ok(service.requests.every((request) => request.authorization === undefined));
    }).pipe(Effect.scoped),
  );

  it.effect("signs out on the service and stands signed out", () =>
    Effect.gen(function* () {
      const { open, sent, gate } = scene();
      const session = yield* open;
      yield* session.initialize;

      const account = yield* session.signOut({ revokeRemote: true });

      assert.deepEqual(account, { status: ACCOUNT_STATUS.SIGNED_OUT });
      assert.deepEqual(session.snapshot(), account);
      assert.equal(sent("/api/auth/sign-out")[0]?.method, HTTP_METHOD.POST);
      // The settings are dropped before the gate's closing publishes them.
      assert.deepEqual(gate.slice(1), ["forget", "close"]);
      assert.equal(yield* session.token.readAccountKey?.() ?? Effect.void, undefined);
    }).pipe(Effect.scoped),
  );

  it.effect("signs out once a hosted call is refused and the session is gone", () =>
    Effect.gen(function* () {
      const { open, state, service, sent } = scene();
      const session = yield* open;
      yield* session.initialize;
      const call = accountCall({ baseUrl: ORIGIN, credential: session.credential });

      // The session ends elsewhere, such as a sign-out in another tab.
      state.user = undefined;

      const answer = yield* Effect.provide(
        call.send({ method: HTTP_METHOD.GET, path: HOSTED_ROUTE }),
        service.layer,
      );

      assert.ok("response" in answer);
      assert.equal(answer.response.status, HTTP_STATUS.UNAUTHORIZED);
      assert.deepEqual(session.snapshot(), { status: ACCOUNT_STATUS.SIGNED_OUT });
      // Read once at launch and once more on the refusal; the refusal was not retried.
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

  it.effect("closes the gate for one person before opening it for another", () =>
    Effect.gen(function* () {
      const { open, state, gate } = scene();
      const session = yield* open;
      yield* session.initialize;

      // Another tab signs in as someone else.
      state.user = { ...USER, id: "user-2", email: "other@example.com" };
      yield* session.refreshOnce();

      const account = session.snapshot();
      assert.equal(account.status === ACCOUNT_STATUS.SIGNED_IN && account.id, "user-2");
      assert.deepEqual(gate.slice(1), ["forget", "close", "settle other@example.com", "open"]);
    }).pipe(Effect.scoped),
  );
});

/** Who a store's session names, moved by the test. */
interface SignedIn {
  email: string | undefined;
}

describe("a settings store that keeps no account of its own", () => {
  const ADA = "ada@example.com";
  const BOB = "bob@example.com";

  /** A cipher-less store over `directory`, its session naming whoever `signedIn` holds. */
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

        // The same person keeps their choices.
        yield* store.settleSessionAccount(ADA);
        assert.deepEqual(yield* store.accountPreferences(), { linkOpen: LINK_OPEN.MAC_APP });

        // Another person on this browser starts from none of them.
        signedIn.email = BOB;
        yield* store.settleSessionAccount(BOB);
        assert.deepEqual(yield* store.accountPreferences(), {});

        // A departure drops what was kept for the one leaving.
        yield* store.set("linkOpen", LINK_OPEN.BROWSER);
        yield* store.clearAccount();
        assert.deepEqual(yield* store.accountPreferences(), {});
      }).pipe(Effect.orDie, Effect.provide([NodeFileSystem.layer, NodePath.layer])),
  );
});
