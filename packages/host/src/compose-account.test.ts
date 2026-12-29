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
import { ConfigProvider, Duration, Effect, Layer } from "effect";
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
      Layer.provide(
        oauthAccountSourceLayer,
        Layer.merge(
          Layer.succeed(SecretCipher, {
            isAvailable: Effect.succeed(true),
            encrypt: (plainText) => Effect.succeed(new TextEncoder().encode(plainText)),
            decrypt: (cipherText) => Effect.succeed(new TextDecoder().decode(cipherText)),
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
        origin: SERVICE_BASE_URL,
        headers: { authorization: "Bearer access-1", accept: "video/mp4" },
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
        origin: SERVICE_BASE_URL,
        headers: { authorization: "Bearer access-1", accept: "video/mp4" },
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

const PICTURE_PASSES = 1_000;

const HOUR_SECONDS = 60 * 60;

const headerOf = (accessToken: string) => ({
  origin: SERVICE_BASE_URL,
  headers: { authorization: `Bearer ${accessToken}`, accept: "video/mp4" },
});

it.effect(
  "pictures read ahead try one renewal between them for each expired token, and are never answered an expired header as a live one",
  () =>
    Effect.gen(function* () {
      const granted = (token: string) =>
        jsonResponse({ access_token: token, refresh_token: "refresh", expires_in: HOUR_SECONDS });

      const refused = () => jsonResponse({ error: "temporarily_unavailable" }, 400);

      const grants = [
        () => granted("first"),
        refused,
        () => granted("second"),
        () => granted("third"),
      ];

      let renewals = 0;

      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        if (!new Request(input, init).url.endsWith("/oauth2/token")) {
          return accountService(input, init);
        }

        renewals += 1;

        return (grants[renewals - 1] ?? refused)();
      });

      const phone = yield* signedInAccount({
        kernel: kernelIn(yield* temporaryDirectoryScoped("account-picture-expired-")),
        machine: Layer.succeed(AppIdentity, {
          appVersion: "0.0.0-test",
          packaged: false,
          platform: PRODUCT_PLATFORM.IOS,
        }),
        screensInProcess: true,
      });

      const passes = Effect.map(
        Effect.all(
          Array.from({ length: PICTURE_PASSES }, () =>
            phone.acts.ACCOUNT_PICTURE_HEADER({ unexpired: true }),
          ),
          { concurrency: 5 },
        ),
        (answers) => [...new Set(answers.map((answer) => JSON.stringify(answer)))],
      );

      yield* phone.session.token.refreshAccount();
      assert.deepEqual(yield* passes, [JSON.stringify(headerOf("first"))]);
      assert.equal(renewals, 1);

      yield* TestClock.adjust(Duration.seconds(HOUR_SECONDS));

      assert.deepEqual(yield* passes, [
        JSON.stringify({ failure: PICTURE_SOURCE_FAILURE.UNRENEWED }),
      ]);
      assert.equal(renewals, 2);
      assert.deepEqual(yield* phone.acts.ACCOUNT_PICTURE_HEADER(undefined), headerOf("first"));

      yield* phone.session.token.refreshAccount();
      assert.deepEqual(yield* passes, [JSON.stringify(headerOf("second"))]);
      assert.equal(renewals, 3);

      yield* TestClock.adjust(Duration.seconds(HOUR_SECONDS));
      assert.deepEqual(yield* passes, [JSON.stringify(headerOf("third"))]);
      assert.equal(renewals, 4);

      const drawn = yield* phone.acts.ACCOUNT_PICTURE_SOURCE({
        owner: PICTURE_OWNER.AGENT,
        agentId: "agent-1",
        pictureId: "picture-1",
        renew: true,
      });

      assert.equal(renewals, 5);
      assert.deepEqual("headers" in drawn && drawn.headers, headerOf("third").headers);
    }).pipe(
      Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())),
      Effect.provide([NodeFileSystem.layer, NodePath.layer]),
    ),
);
