// compose-account.test.ts -- session replay's answer across an account deletion and a later sign-in, and the account's access across a read and a sign-out, over the desktop's account source; and a browser tab's account steps refused rather than dying, a change during the launch's read heard, and a sign-in's count sent before the tab leaves, over the cookie source. And a picture's source asked renewed, answered by whether the header moved past the one the picture was refused under.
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
import { ConfigProvider, Effect, Layer } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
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

/**
 * The account concern on an ordinary run, over the real settings store and a
 * kernel whose events the test reads: what it tells the renderers about
 * recording as an account is deleted and another sign-in lands.
 */

const ACCOUNT_BASE_URL = "https://account.example.test/api/auth";

/** The hosted service's origin, which the kernel derives from the account's address. */
const SERVICE_BASE_URL = "https://account.example.test";

/** A consent the developer grants at once: the trip is the exchange itself. */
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

/** The account service, answered: the deletion, then the second sign-in's exchange and identity. */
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

/** Real event-loop turns until `holds`, since the store's file I/O is real. */
const until = (holds: () => boolean) =>
  Effect.promise(async () => {
    for (let turn = 0; turn < 2_000 && !holds(); turn += 1) await nextTurn();
  });

/**
 * The account concern over the real settings store, already holding a
 * signed-in account, linked and started on `machine`'s identity and whatever
 * else it adds.
 */
const signedInAccount = (input: {
  readonly kernel: HostKernel;
  readonly machine: Layer.Layer<AppIdentity>;
  readonly screensInProcess?: boolean;
}) => desktopAccount({ ...input, consent: grantingConsent, signedIn: true });

/**
 * The account concern over the desktop's own account source and the real
 * settings store, holding a signed-in account where `signedIn` asks for one,
 * its sign-ins taken through `consent`.
 */
const desktopAccount = (input: {
  readonly kernel: HostKernel;
  readonly machine: Layer.Layer<AppIdentity>;
  readonly consent: OpenConsent;
  readonly signedIn: boolean;
  /** Whether the screens run in the host's own process, as the phone's do (`PlatformScreensInProcess`). */
  readonly screensInProcess?: boolean;
  /** The host's capability gate, as `compose-host.ts` links it; none moves nothing. */
  readonly capabilities?: {
    readonly startCapabilities: Effect.Effect<void>;
    readonly stopCapabilities: Effect.Effect<void>;
  };
}) =>
  Effect.gen(function* () {
    const machine = Layer.mergeAll(
      input.machine,
      Layer.succeed(HostKernelTag, input.kernel),
      Layer.succeed(Environment, ConfigProvider.fromEnvRecord({})),
      // The desktop's own account source. The store keeps an account only
      // where that source's cipher can encrypt one.
      Layer.provide(
        oauthAccountSourceLayer,
        Layer.merge(
          Layer.succeed(SecretCipher, {
            isAvailable: () => true,
            encrypt: (plainText) => new TextEncoder().encode(plainText),
            decrypt: (cipherText) => new TextDecoder().decode(cipherText),
          }),
          Layer.succeed(SignInConsent, { open: input.consent }),
        ),
      ),
      NodeFileSystem.layer,
      NodePath.layer,
      input.screensInProcess === true ? Layer.succeed(PlatformScreensInProcess, true) : Layer.empty,
    );

    // Settings' lifetime is not run, so its counted events stay disarmed and send nothing.
    const settings = yield* Effect.provide(composeSettings(), machine);

    if (input.signedIn) {
      yield* Effect.orDie(
        settings.store.setAccount({
          accessToken: "access-1",
          refreshToken: "refresh-1",
          // The Mac's own session, which a deletion is made under.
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
      ...input.capabilities,
    });
    yield* account.lifetime;

    return account;
  });

it.effect(
  "a session that stays signed in as another person, as a renewal whose identity read names someone else, stops the last person's capabilities before starting the next's, and a new address for the same person stops nothing",
  () => {
    /** Who the account service's identity read names. */
    let named = { sub: "user-1", email: "dana@example.com" };

    const identity: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);

      if (request.url === `${ACCOUNT_BASE_URL}/oauth2/userinfo`) return jsonResponse(named);

      return accountService(input, init);
    };

    return Effect.gen(function* () {
      // Note that the identity read runs on a flight of its own, outside this test's services, so it reaches the platform's fetch.
      vi.spyOn(globalThis, "fetch").mockImplementation(identity);
      const stateRoot = yield* temporaryDirectoryScoped("account-switch-");
      const gate: string[] = [];

      const kernel = hostKernelOver({
        stateRoot,
        runMode: runModeFor({ capture: false, fixture: false }),
        accountBaseUrl: ACCOUNT_BASE_URL,
        now: () => 0,
        createId: () => "id",
        report: () => undefined,
        emit: () => undefined,
      });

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
        },
      });

      const emailNow = () => {
        const now = account.session.snapshot();

        return now.status === ACCOUNT_STATUS.SIGNED_IN ? now.email : undefined;
      };

      // The identity read names the stored person at a new address, then at another.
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
  "a picture's source, and where every picture stands, carry the account's header only to screens in the host's own process, and are answered nothing elsewhere",
  () =>
    Effect.gen(function* () {
      const kernelIn = (stateRoot: string) =>
        hostKernelOver({
          stateRoot,
          runMode: runModeFor({ capture: false, fixture: false }),
          accountBaseUrl: ACCOUNT_BASE_URL,
          now: () => 0,
          createId: () => "id",
          report: () => undefined,
          emit: () => undefined,
        });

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
      // Where every picture stands is answered on the same terms: the service's origin and the header to the phone alone.
      assert.deepEqual(yield* phone.acts.ACCOUNT_PICTURE_HEADER(undefined), {
        origin: SERVICE_BASE_URL,
        headers: { authorization: "Bearer access-1", accept: "video/mp4" },
      });
      assert.deepEqual(yield* window.acts.ACCOUNT_PICTURE_HEADER(undefined), {
        failure: PICTURE_SOURCE_FAILURE.UNOFFERED,
      });
    }).pipe(Effect.provide([NodeFileSystem.layer, NodePath.layer])),
);
