import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import type { OpenConsent } from "@repo/credentials";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { PICTURE_OWNER, PICTURE_SOURCE_FAILURE } from "@repo/features/picture-source-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { jsonResponse } from "@repo/wire/testing";
import { ConfigProvider, Deferred, Duration, Effect, Fiber, Layer } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import { composeAccount } from "./compose-account.js";
import { composeSettings } from "./compose-settings.js";
import { HostKernelTag } from "./effect/kernel.js";
import {
  AppIdentity,
  Environment,
  PlatformScreensInProcess,
  SecretCipher,
  SignInConsent,
} from "./effect/seams.js";
import { type HostKernel, hostKernelOver } from "./host-kernel.js";
import { oauthAccountSourceLayer } from "./oauth-account-source.js";
import { runModeFor } from "./run-mode.js";
import { EncryptedStorageUnavailable } from "./settings-store.js";

const ACCOUNT_BASE_URL = "https://account.example.test/api/auth";

const SERVICE_BASE_URL = "https://account.example.test";

const grantingConsent: OpenConsent = (options) => ({
  signInEffect: () =>
    options.exchange({
      code: "auth-code",
      state: "state",
      redirectUri: "http://127.0.0.1:1/callback",
      codeVerifier: "verifier",
    }),
  cancel: () => undefined,
  reopen: () => undefined,
});

const accountService: typeof globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);

  if (request.url === `${ACCOUNT_BASE_URL}/delete-user`)
    return jsonResponse({ success: true, message: "User deleted" });

  if (request.url === `${ACCOUNT_BASE_URL}/oauth2/token`)
    return jsonResponse({ access_token: "access-2", refresh_token: "refresh-2" });

  if (request.url === `${ACCOUNT_BASE_URL}/oauth2/userinfo`)
    return jsonResponse({ sub: "user-2", email: "dev@example.com" });
  throw new Error(`this test reaches no network: ${request.url}`);
};

const until = (holds: () => boolean) =>
  Effect.promise(async () => {
    for (let turn = 0; turn < 2_000 && !holds(); turn += 1) await nextTurn();
  });

const kernelIn = (stateRoot: string) =>
  hostKernelOver({
    stateRoot,
    runMode: runModeFor({ capture: false, fixture: false }),
    accountBaseUrl: ACCOUNT_BASE_URL,
    now: () => 0,
    createId: () => "id",
    report: () => undefined,
    emit: () => undefined,
    openExternal: async () => undefined,
  });

const signedInAccount = (input: {
  readonly kernel: HostKernel;
  readonly machine: Layer.Layer<AppIdentity>;
  readonly screensInProcess?: boolean;
}) => desktopAccount({ ...input, consent: grantingConsent, signedIn: true });

const desktopAccount = (input: {
  readonly kernel: HostKernel;
  readonly machine: Layer.Layer<AppIdentity>;
  readonly consent: OpenConsent;
  readonly signedIn: boolean;
  readonly screensInProcess?: boolean;
  readonly decrypt?: (cipherText: Uint8Array) => Effect.Effect<string, EncryptedStorageUnavailable>;
  readonly capabilities?: {
    readonly startCapabilities: Effect.Effect<void>;
    readonly stopCapabilities: Effect.Effect<void>;
    readonly closeKept: Effect.Effect<void>;
  };
}) =>
  Effect.gen(function* () {
    const machine = Layer.mergeAll(
      input.machine,
      Layer.succeed(HostKernelTag, input.kernel),
      Layer.succeed(Environment, ConfigProvider.fromEnvRecord({})),
      Layer.provide(
        oauthAccountSourceLayer,
        Layer.merge(
          Layer.succeed(SecretCipher, {
            isAvailable: Effect.succeed(true),
            encrypt: (plainText) => Effect.succeed(new TextEncoder().encode(plainText)),
            decrypt:
              input.decrypt ??
              ((cipherText) => Effect.succeed(new TextDecoder().decode(cipherText))),
          }),
          Layer.succeed(SignInConsent, { open: input.consent }),
        ),
      ),
      NodeFileSystem.layer,
      NodePath.layer,
      input.screensInProcess === true ? Layer.succeed(PlatformScreensInProcess, true) : Layer.empty,
    );

    const settings = yield* Effect.provide(composeSettings(), machine);

    if (input.signedIn) {
      yield* Effect.orDie(
        settings.store.setAccount({
          accessToken: "access-1",
          refreshToken: "refresh-1",
          sessionToken: "session-1",
          id: "user-1",
          email: "dev@example.com",
          provider: ACCOUNT_PROVIDER.GITHUB,
        }),
      );
    }

    const account = yield* Effect.provide(composeAccount({ settings }), machine);
    yield* account.link({
      startCapabilities: Effect.void,
      stopCapabilities: Effect.void,
      closeKept: Effect.void,
      ...input.capabilities,
    });
    yield* account.lifetime;

    return account;
  });

it.effect(
  "a session that stays signed in as another person, as a renewal whose identity read names someone else, stops the last person's capabilities before starting the next's, and a new address for the same person stops nothing",
  () => {
    let named = { sub: "user-1", email: "dana@example.com" };

    const identity: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);

      if (request.url === `${ACCOUNT_BASE_URL}/oauth2/userinfo`) return jsonResponse(named);

      return accountService(input, init);
    };

    return Effect.gen(function* () {
      vi.spyOn(globalThis, "fetch").mockImplementation(identity);
      const stateRoot = yield* temporaryDirectoryScoped("account-switch-");
      const gate: string[] = [];

      const kernel = kernelIn(stateRoot);

      const account = yield* desktopAccount({
        kernel,
        machine: Layer.succeed(AppIdentity, {
          appVersion: "0.0.0-test",
          packaged: false,
          platform: PRODUCT_PLATFORM.DESKTOP,
        }),
        consent: grantingConsent,
        signedIn: true,
        capabilities: {
          startCapabilities: Effect.sync(() => void gate.push("start")),
          stopCapabilities: Effect.sync(() => void gate.push("stop")),
          closeKept: Effect.sync(() => void gate.push("close kept")),
        },
      });

      const emailNow = () => {
        const now = account.session.snapshot();

        return now.status === ACCOUNT_STATUS.SIGNED_IN ? now.email : undefined;
      };

      yield* account.session.refreshOnce();
      named = { sub: "user-1", email: "dana@new.example.com" };
      yield* account.session.refreshOnce();
      yield* until(() => emailNow() === "dana@new.example.com");
      assert.equal(emailNow(), "dana@new.example.com");
      assert.deepEqual(gate, []);

      named = { sub: "user-2", email: "eli@example.com" };
      yield* account.session.refreshOnce();
      yield* until(() => gate.length === 2);
      assert.deepEqual(gate, ["stop", "start"]);
    }).pipe(
      Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())),
      Effect.provideService(FetchHttpClient.Fetch, identity),
      Effect.provide([NodeFileSystem.layer, NodePath.layer]),
    );
  },
);

it.effect(
  "a launch whose Keychain prompt waits says who is signed in, and one denied asks for a sign-in while the view and the tokens kept on disk stay",
  () =>
    Effect.gen(function* () {
      vi.spyOn(globalThis, "fetch").mockImplementation(accountService);
      const stateRoot = yield* temporaryDirectoryScoped("account-denied-");
      const kernel = kernelIn(stateRoot);

      const machine = Layer.succeed(AppIdentity, {
        appVersion: "0.0.0-test",
        packaged: false,
        platform: PRODUCT_PLATFORM.DESKTOP,
      });

      yield* signedInAccount({ kernel, machine });
      const answered = yield* Deferred.make<never, EncryptedStorageUnavailable>();
      const gate: string[] = [];

      const denied = yield* desktopAccount({
        kernel: kernelIn(stateRoot),
        machine,
        consent: grantingConsent,
        signedIn: false,
        decrypt: () => Deferred.await(answered),
        capabilities: {
          startCapabilities: Effect.sync(() => void gate.push("start")),
          stopCapabilities: Effect.sync(() => void gate.push("stop")),
          closeKept: Effect.andThen(
            Effect.promise(() => nextTurn()),
            Effect.sync(() => void gate.push("close kept")),
          ),
        },
      });

      const asked = yield* Effect.forkChild(
        Effect.andThen(
          denied.session.token.readAccessToken(),
          Effect.sync(() => void gate.push("no token")),
        ),
      );

      const refreshed = yield* Effect.forkChild(denied.session.refreshOnce());
      yield* Effect.yieldNow;
      assert.equal(denied.session.snapshot().status, ACCOUNT_STATUS.SIGNED_IN);

      yield* Deferred.fail(answered, new EncryptedStorageUnavailable());
      yield* Fiber.join(asked);
      yield* Fiber.join(refreshed);
      yield* until(() => gate.includes("stop"));
      assert.deepEqual(denied.session.snapshot(), {
        status: ACCOUNT_STATUS.SIGNED_OUT,
        unopened: true,
      });
      assert.equal(gate[0], "close kept");
      assert.deepEqual(new Set(gate), new Set(["close kept", "stop", "no token"]));

      const next = yield* desktopAccount({
        kernel: kernelIn(stateRoot),
        machine,
        consent: grantingConsent,
        signedIn: false,
        screensInProcess: true,
      });

      assert.equal(next.session.snapshot().status, ACCOUNT_STATUS.SIGNED_IN);
      assert.deepEqual(yield* next.acts.ACCOUNT_PICTURE_HEADER(undefined), {
        origin: SERVICE_BASE_URL,
        headers: { authorization: "Bearer access-1", accept: "video/mp4" },
      });
    }).pipe(
      Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())),
      Effect.provideService(FetchHttpClient.Fetch, accountService),
      Effect.provide([NodeFileSystem.layer, NodePath.layer]),
    ),
);

it.effect(
  "a picture's source, and where every picture stands, carry the account's header only to screens in the host's own process, and are answered nothing elsewhere",
  () =>
    Effect.gen(function* () {
      const machine = Layer.succeed(AppIdentity, {
        appVersion: "0.0.0-test",
        packaged: false,
        platform: PRODUCT_PLATFORM.IOS,
      });

      const picture = { owner: PICTURE_OWNER.AGENT, agentId: "agent-1", pictureId: "picture-1" };

      const phone = yield* signedInAccount({
        kernel: kernelIn(yield* temporaryDirectoryScoped("account-picture-phone-")),
        machine,
        screensInProcess: true,
      });

      const window = yield* signedInAccount({
        kernel: kernelIn(yield* temporaryDirectoryScoped("account-picture-window-")),
        machine,
      });

      assert.deepEqual(yield* phone.acts.ACCOUNT_PICTURE_SOURCE(picture), {
        uri: `${SERVICE_BASE_URL}/api/agents/agent-1/pictures/picture-1`,
        headers: { authorization: "Bearer access-1", accept: "video/mp4" },
      });
      assert.deepEqual(yield* window.acts.ACCOUNT_PICTURE_SOURCE(picture), {
        failure: PICTURE_SOURCE_FAILURE.UNOFFERED,
      });
      assert.deepEqual(yield* phone.acts.ACCOUNT_PICTURE_HEADER(undefined), {
        headers: { authorization: "Bearer access-1", accept: "video/mp4" },
        expiresAt: undefined,
      });
      assert.deepEqual(yield* window.acts.ACCOUNT_PICTURE_HEADER(undefined), {
        failure: PICTURE_SOURCE_FAILURE.UNOFFERED,
      });
    }).pipe(Effect.provide([NodeFileSystem.layer, NodePath.layer])),
);

it.effect(
  "a picture refused under the header the account has since renewed is answered under the renewed bearer, even where its own renewal leaves that bearer standing",
  () =>
    Effect.gen(function* () {
      vi.spyOn(globalThis, "fetch").mockImplementation(accountService);

      const phone = yield* signedInAccount({
        kernel: kernelIn(yield* temporaryDirectoryScoped("account-picture-renewed-")),
        machine: Layer.succeed(AppIdentity, {
          appVersion: "0.0.0-test",
          packaged: false,
          platform: PRODUCT_PLATFORM.IOS,
        }),
        screensInProcess: true,
      });

      assert.deepEqual(yield* phone.acts.ACCOUNT_PICTURE_HEADER(undefined), {
        headers: { authorization: "Bearer access-1", accept: "video/mp4" },
        expiresAt: undefined,
      });

      yield* Effect.ignore(phone.session.token.refreshAccount());

      assert.deepEqual(
        yield* phone.acts.ACCOUNT_PICTURE_SOURCE({
          owner: PICTURE_OWNER.AGENT,
          agentId: "agent-1",
          pictureId: "picture-1",
          renew: true,
        }),
        {
          uri: `${SERVICE_BASE_URL}/api/agents/agent-1/pictures/picture-1`,
          headers: { authorization: "Bearer access-2", accept: "video/mp4" },
        },
      );
    }).pipe(
      Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())),
      Effect.provideService(FetchHttpClient.Fetch, accountService),
      Effect.provide([NodeFileSystem.layer, NodePath.layer]),
    ),
);

const PICTURE_PASSES = 50;

const HOUR_SECONDS = 60 * 60;

const headerOf = (accessToken: string, expiresAt: number) => ({
  headers: { authorization: `Bearer ${accessToken}`, accept: "video/mp4" },
  expiresAt,
});

const grantingService = (grant: (renewals: number) => Response) => {
  let renewals = 0;

  const fetch: typeof globalThis.fetch = async (input, init) => {
    if (!new Request(input, init).url.endsWith("/oauth2/token")) return accountService(input, init);
    renewals += 1;

    return grant(renewals);
  };

  return { fetch, renewals: () => renewals };
};

const signedInPhone = (directory: string) =>
  Effect.gen(function* () {
    const phone = yield* signedInAccount({
      kernel: kernelIn(yield* temporaryDirectoryScoped(directory)),
      machine: Layer.succeed(AppIdentity, {
        appVersion: "0.0.0-test",
        packaged: false,
        platform: PRODUCT_PLATFORM.IOS,
      }),
      screensInProcess: true,
    });

    const header = phone.acts.ACCOUNT_PICTURE_HEADER(undefined);

    return {
      header,
      passes: Effect.all(
        Array.from({ length: PICTURE_PASSES }, () => header),
        { concurrency: "unbounded" },
      ),
      renew: phone.session.token.refreshAccount(),
      signOut: phone.session.signOut(),
    };
  });

const settled = <Answer, Failure>(asked: Fiber.Fiber<Answer, Failure>) =>
  Effect.gen(function* () {
    while (asked.pollUnsafe() === undefined) {
      yield* Effect.promise(() => nextTurn());
      yield* TestClock.adjust(Duration.seconds(1));
    }

    return yield* Fiber.join(asked);
  });

const grantedAs = (accessToken: string) =>
  jsonResponse({ access_token: accessToken, refresh_token: "refresh", expires_in: HOUR_SECONDS });

it.effect(
  "pictures share one renewal once the account's token has expired, and none before",
  () => {
    const service = grantingService((renewals) => grantedAs(`token-${renewals}`));

    return Effect.gen(function* () {
      const phone = yield* signedInPhone("account-picture-expired-");

      yield* phone.renew;
      const hour = HOUR_SECONDS * 1_000;
      assert.deepEqual(
        new Set((yield* phone.passes).map((each) => JSON.stringify(each))),
        new Set([JSON.stringify(headerOf("token-1", hour))]),
      );
      assert.equal(service.renewals(), 1);

      yield* TestClock.adjust(Duration.millis(hour));
      assert.deepEqual(
        new Set((yield* phone.passes).map((each) => JSON.stringify(each))),
        new Set([JSON.stringify(headerOf("token-2", 2 * hour))]),
      );
      assert.equal(service.renewals(), 2);

      yield* phone.signOut;
      assert.deepEqual(yield* phone.header, { failure: PICTURE_SOURCE_FAILURE.SIGNED_OUT });
    }).pipe(
      Effect.provideService(FetchHttpClient.Fetch, service.fetch),
      Effect.provide([NodeFileSystem.layer, NodePath.layer]),
    );
  },
);

it.effect(
  "while the service cannot be reached an expired token is never answered, and the first ask once it is back answers a live header",
  () => {
    let reachable = true;

    const service = grantingService((renewals) => {
      if (!reachable) throw new TypeError("offline");

      return grantedAs(`token-${renewals}`);
    });

    return Effect.gen(function* () {
      const phone = yield* signedInPhone("account-picture-unreachable-");

      yield* phone.renew;
      yield* TestClock.adjust(Duration.seconds(HOUR_SECONDS));
      reachable = false;

      const away = yield* Effect.forkChild(phone.passes);
      const refused = yield* settled(away);

      assert.ok(
        refused.every(
          (each) => "failure" in each && each.failure === PICTURE_SOURCE_FAILURE.UNRENEWED,
        ),
      );
      assert.ok(
        service.renewals() <= 8,
        `${service.renewals()} renewals for ${PICTURE_PASSES} asks`,
      );

      const unreachable = service.renewals();
      reachable = true;
      const back = yield* phone.header;

      assert.ok("headers" in back);
      assert.equal(service.renewals(), unreachable + 1);
    }).pipe(
      Effect.provideService(FetchHttpClient.Fetch, service.fetch),
      Effect.provide([NodeFileSystem.layer, NodePath.layer]),
    );
  },
);
