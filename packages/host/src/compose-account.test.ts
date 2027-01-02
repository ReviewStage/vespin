import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import type { OpenConsent } from "@repo/credentials";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { accountCall, CALL_FAULT, callAnswered } from "@repo/features";
import { PRODUCT_EVENT, PRODUCT_PLATFORM, type ProductEvent } from "@repo/features/analytics";
import {
  AUTH_EVENT,
  AUTH_RENEWAL_OUTCOME,
  AUTH_RETRY_OUTCOME,
  authCrumb,
  FORCED_SIGN_OUT_REASON,
} from "@repo/features/auth-watch";
import { PICTURE_OWNER, PICTURE_SOURCE_FAILURE } from "@repo/features/picture-source-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { APP_SETTING_SCHEMA } from "@repo/settings";
import { HTTP_METHOD, HTTP_STATUS } from "@repo/wire";
import { jsonResponse } from "@repo/wire/testing";
import * as Sentry from "@sentry/core";
import { ServerRuntimeClient } from "@sentry/core/server";
import { ConfigProvider, Deferred, Duration, Effect, Fiber, Layer, Stream } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import { composeAccount } from "./compose-account.js";
import { composeSettings } from "./compose-settings.js";
import { HostKernelTag } from "./effect/kernel.js";
import {
  AppIdentity,
  Environment,
  PlatformAuthWatch,
  PlatformEventCapture,
  PlatformScreensInProcess,
  SecretCipher,
  SignInConsent,
} from "./effect/seams.js";
import { type HostKernel, hostKernelOver } from "./host-kernel.js";
import { oauthAccountSourceLayer } from "./oauth-account-source.js";
import { runModeFor } from "./run-mode.js";
import { sentryTelemetryLayer } from "./sentry-telemetry.js";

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
  readonly watched?: Layer.Layer<never>;
  readonly usageData?: boolean;
}) => desktopAccount({ ...input, consent: grantingConsent, signedIn: true });

const desktopAccount = (input: {
  readonly kernel: HostKernel;
  readonly machine: Layer.Layer<AppIdentity>;
  readonly consent: OpenConsent;
  readonly signedIn: boolean;
  readonly screensInProcess?: boolean;
  readonly watched?: Layer.Layer<never>;
  readonly usageData?: boolean;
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
      input.watched ?? Layer.empty,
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

    if (input.usageData !== undefined) {
      yield* Effect.orDie(settings.store.set(APP_SETTING_SCHEMA.usageData.field, input.usageData));
    }

    const account = yield* Effect.provide(composeAccount({ settings }), machine);
    yield* account.link({
      startCapabilities: Effect.void,
      stopCapabilities: Effect.void,
      ...input.capabilities,
    });
    yield* settings.link({
      credential: account.session.credential,
      readAccountKey: () => account.session.token.readAccountKey?.() ?? Effect.succeed(undefined),
      confirmAccount: () => Effect.void,
    });
    yield* account.lifetime;

    if (input.watched !== undefined) yield* settings.lifetime;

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
      assert.deepEqual(
        yield* phone.acts.ACCOUNT_PICTURE_SOURCE({
          ...picture,
          owner: PICTURE_OWNER.AGENT_BACKGROUND,
        }),
        {
          uri: `${SERVICE_BASE_URL}/api/agents/agent-1/background/picture-1`,
          headers: { authorization: "Bearer access-1", accept: "video/mp4" },
        },
      );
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
      credential: phone.session.credential,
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

it.effect.each<readonly [label: string, grant: () => Response, answer: string | number]>([
  [
    "is the network's fault while the service answers no renewal",
    () => {
      throw new TypeError("offline");
    },
    CALL_FAULT.NETWORK,
  ],
  [
    "stands as refused where the service answers its renewal with an error",
    () => jsonResponse({ error: "server_error" }, 500),
    HTTP_STATUS.UNAUTHORIZED,
  ],
])("a call refused for an expired token %s", ([, grant, answer]) => {
  const granting = grantingService(grant);

  const service: typeof globalThis.fetch = async (input, init) =>
    new Request(input, init).url === `${SERVICE_BASE_URL}/api/tasks`
      ? jsonResponse({ error: "invalid-token" }, HTTP_STATUS.UNAUTHORIZED)
      : granting.fetch(input, init);

  return Effect.gen(function* () {
    const phone = yield* signedInPhone("account-call-unrenewed-");

    const asked = yield* Effect.forkChild(
      accountCall({ baseUrl: SERVICE_BASE_URL, credential: phone.credential }).send({
        method: HTTP_METHOD.GET,
        path: "/api/tasks",
      }),
    );

    const answered = yield* settled(asked);

    assert.equal(callAnswered(answered) ? answered.response.status : answered.fault, answer);
  }).pipe(
    Effect.provide(FetchHttpClient.layer),
    Effect.provideService(FetchHttpClient.Fetch, service),
    Effect.provide([NodeFileSystem.layer, NodePath.layer]),
  );
});

const PLANTED = {
  ACCESS: "planted-access-5f1c",
  REFRESH: "planted-refresh-9b2e",
  BEARER: "Bearer planted-bearer-77aa",
} as const;

const PLANTED_WORDS = `${PLANTED.BEARER} refresh_token=${PLANTED.REFRESH} dev@example.com`;

const refusedWith = (error: string, status: number) =>
  jsonResponse({ error, error_description: PLANTED_WORDS }, status);

const plantedGrant = () =>
  jsonResponse({ access_token: PLANTED.ACCESS, refresh_token: PLANTED.REFRESH });

const answering = (answers: {
  readonly grant: () => Response;
  readonly identity?: () => Response;
  readonly renewedCall?: () => Response;
}): typeof globalThis.fetch => {
  return async (input, init) => {
    const request = new Request(input, init);

    if (request.url.endsWith("/oauth2/token")) return answers.grant();

    if (request.url.endsWith("/oauth2/userinfo"))
      return answers.identity?.() ?? jsonResponse({ sub: "user-1", email: "dev@example.com" });

    return request.headers.get("authorization") === `Bearer ${PLANTED.ACCESS}`
      ? (answers.renewedCall?.() ?? jsonResponse({}))
      : refusedWith("invalid_token", HTTP_STATUS.UNAUTHORIZED);
  };
};

const sentryHeard = Effect.gen(function* () {
  const metrics: Sentry.Metric[] = [];

  const client = new ServerRuntimeClient({
    dsn: "https://key@sentry.test/1",
    integrations: [],
    stackParser: () => [],
    transport: () => ({ send: async () => ({}), flush: async () => true }),
    beforeSendMetric: (metric) => {
      metrics.push(metric);

      return metric;
    },
  });

  yield* Effect.acquireRelease(
    Effect.sync(() => {
      Sentry.getIsolationScope().clearBreadcrumbs();
      Sentry.getCurrentScope().setClient(client);
    }),
    () =>
      Effect.sync(() => {
        Sentry.getIsolationScope().clearBreadcrumbs();
        Sentry.getCurrentScope().setClient(undefined);
      }),
  );

  return { metrics, crumbs: () => Sentry.getIsolationScope().getScopeData().breadcrumbs };
});

const SIGN_OUT_CHANGES = 2;

const offline = (): Response => {
  throw new TypeError(`fetch failed: ${PLANTED_WORDS}`);
};

const unauthorized = () => refusedWith("invalid_token", HTTP_STATUS.UNAUTHORIZED);

it.effect.each([
  {
    label: "a renewed call that is answered recovers",
    answers: { grant: plantedGrant },
    renewal: AUTH_RENEWAL_OUTCOME.OK,
    retry: AUTH_RETRY_OUTCOME.RECOVERED,
  },
  {
    label: "a renewed call refused again does not recover",
    answers: { grant: plantedGrant, renewedCall: unauthorized },
    renewal: AUTH_RENEWAL_OUTCOME.OK,
    retry: AUTH_RETRY_OUTCOME.REFUSED,
  },
  {
    label: "a renewed call nothing answers does not recover",
    answers: { grant: plantedGrant, renewedCall: offline },
    renewal: AUTH_RENEWAL_OUTCOME.OK,
    retry: AUTH_RETRY_OUTCOME.NETWORK,
  },
  {
    label: "a refused grant signs the account out",
    answers: { grant: () => refusedWith("invalid_grant", 400) },
    renewal: AUTH_RENEWAL_OUTCOME.REFUSED,
    retry: AUTH_RETRY_OUTCOME.NOT_RENEWED,
    signedOut: FORCED_SIGN_OUT_REASON.GRANT_REFUSED,
  },
  {
    label: "a renewed token refused at once signs the account out",
    answers: { grant: plantedGrant, identity: unauthorized },
    renewal: AUTH_RENEWAL_OUTCOME.OK,
    signedOut: FORCED_SIGN_OUT_REASON.RENEWED_TOKEN_REFUSED,
  },
  {
    label: "a grant nothing answers keeps the account",
    answers: { grant: offline },
    renewal: AUTH_RENEWAL_OUTCOME.NETWORK,
    retry: AUTH_RETRY_OUTCOME.NOT_RENEWED,
  },
  {
    label: "a grant the service fails keeps the account",
    answers: { grant: () => refusedWith("server_error", 400) },
    renewal: AUTH_RENEWAL_OUTCOME.FAILED,
    retry: AUTH_RETRY_OUTCOME.NOT_RENEWED,
  },
])(
  "$label, and Sentry and PostHog hear only which outcome it was, never a token",
  ({ answers, renewal, retry, signedOut }) => {
    const service = answering(answers);

    return Effect.gen(function* () {
      const sentry = yield* sentryHeard;
      const counted: ProductEvent[] = [];

      const phone = yield* signedInAccount({
        kernel: kernelIn(yield* temporaryDirectoryScoped("account-auth-watch-")),
        machine: Layer.succeed(AppIdentity, {
          appVersion: "0.1.0",
          packaged: true,
          platform: PRODUCT_PLATFORM.IOS,
        }),
        watched: Layer.mergeAll(
          sentryTelemetryLayer(Sentry.metrics),
          Layer.succeed(PlatformEventCapture, (event) => void counted.push(event)),
          Layer.succeed(PlatformAuthWatch, (event) => Sentry.addBreadcrumb(authCrumb(event))),
        ),
      });

      const changes = yield* phone.session.changes;

      const cleared = yield* changes.pipe(
        Stream.filter(({ status }) => status === ACCOUNT_STATUS.SIGNED_OUT),
        Stream.take(SIGN_OUT_CHANGES),
        Stream.runDrain,
        Effect.forkChild,
      );

      yield* settled(
        yield* Effect.forkChild(
          accountCall({ baseUrl: SERVICE_BASE_URL, credential: phone.session.credential }).send({
            method: HTTP_METHOD.GET,
            path: "/api/tasks",
          }),
        ),
      );

      if (signedOut !== undefined) yield* Fiber.join(cleared);

      const crumbs = sentry.crumbs().filter(({ category }) => category === "auth");
      const crumbOf = (kind: string) => crumbs.filter(({ message }) => message === kind);
      const countOf = (name: string) => counted.filter((event) => event.name === name);

      assert.deepEqual(
        crumbOf(AUTH_EVENT.RENEWAL).map(({ data }) => data?.["outcome"]),
        [renewal],
      );
      assert.deepEqual(
        countOf(PRODUCT_EVENT.ACCOUNT_RENEWAL).map(({ properties }) => properties.renewal_outcome),
        [renewal],
      );
      assert.deepEqual(
        crumbOf(AUTH_EVENT.FORCED_SIGN_OUT).map(({ data }) => data),
        signedOut === undefined ? [] : [{ reason: signedOut }],
      );
      assert.deepEqual(
        countOf(PRODUCT_EVENT.ACCOUNT_FORCED_SIGN_OUT).map(({ properties }) => properties),
        signedOut === undefined ? [] : [{ forced_sign_out_reason: signedOut }],
      );

      if (retry !== undefined) {
        assert.deepEqual(
          crumbOf(AUTH_EVENT.RETRY).map(({ data }) => data),
          [{ outcome: retry }],
        );
        assert.deepEqual(
          countOf(PRODUCT_EVENT.ACCOUNT_RETRY).map(({ properties }) => properties),
          [{ retry_outcome: retry }],
        );
      }

      assert.deepEqual(
        sentry.metrics.map(({ name }) => name).toSorted(),
        crumbs.map(({ message }) => `auth.${message}`).toSorted(),
      );

      const sent = JSON.stringify([sentry.metrics, sentry.crumbs(), counted]);

      for (const secret of [...Object.values(PLANTED), "access-1", "refresh-1", "dev@example.com"])
        assert.equal(sent.includes(secret), false, secret);
    }).pipe(
      Effect.provide(FetchHttpClient.layer),
      Effect.provideService(FetchHttpClient.Fetch, service),
      Effect.provide([NodeFileSystem.layer, NodePath.layer]),
    );
  },
);

const FLUSHED_WITHIN = Duration.minutes(2);

it.effect.each([
  {
    label: "a desktop sends its refused renewal, retry and forced sign-out once signed in again",
    usageData: true,
    sent: [
      [PRODUCT_EVENT.ACCOUNT_RENEWAL, { renewal_outcome: AUTH_RENEWAL_OUTCOME.REFUSED }],
      [
        PRODUCT_EVENT.ACCOUNT_FORCED_SIGN_OUT,
        { forced_sign_out_reason: FORCED_SIGN_OUT_REASON.GRANT_REFUSED },
      ],
      [PRODUCT_EVENT.ACCOUNT_RETRY, { retry_outcome: AUTH_RETRY_OUTCOME.NOT_RENEWED }],
    ],
  },
  {
    label: "a desktop that does not share usage data sends none of them",
    usageData: false,
    sent: [],
  },
])("$label", ({ usageData, sent }) => {
  const batches: string[] = [];
  const flushed = Deferred.makeUnsafe<void>();
  let grant = () => refusedWith("invalid_grant", 400);
  const account = answering({ grant: () => grant() });

  const service: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);

    if (!request.url.endsWith("/api/events")) return account(request);

    if (request.headers.get("authorization") !== `Bearer ${PLANTED.ACCESS}`) return unauthorized();
    batches.push(await request.text());
    Deferred.doneUnsafe(flushed, Effect.void);

    return new Response(null, { status: 204 });
  };

  return Effect.gen(function* () {
    const desktop = yield* signedInAccount({
      kernel: kernelIn(yield* temporaryDirectoryScoped("account-desktop-signed-out-")),
      machine: Layer.succeed(AppIdentity, {
        appVersion: "0.1.0",
        packaged: true,
        platform: PRODUCT_PLATFORM.DESKTOP,
      }),
      watched: Layer.empty,
      usageData,
    });

    const changes = yield* desktop.session.changes;

    const cleared = yield* changes.pipe(
      Stream.filter(({ status }) => status === ACCOUNT_STATUS.SIGNED_OUT),
      Stream.take(SIGN_OUT_CHANGES),
      Stream.runDrain,
      Effect.forkChild,
    );

    yield* accountCall({ baseUrl: SERVICE_BASE_URL, credential: desktop.session.credential }).send({
      method: HTTP_METHOD.GET,
      path: "/api/tasks",
    });
    yield* Fiber.join(cleared);
    assert.deepEqual(batches, []);

    grant = () => grantedAs(PLANTED.ACCESS);
    yield* desktop.acts.ACCOUNT_BEGIN_SIGN_IN({ provider: ACCOUNT_PROVIDER.GITHUB });
    assert.equal(desktop.session.snapshot().status, ACCOUNT_STATUS.SIGNED_IN);
    yield* TestClock.adjust(FLUSHED_WITHIN);
    yield* usageData ? Deferred.await(flushed) : until(() => batches.length > 0);

    const names = new Set<string>([
      PRODUCT_EVENT.ACCOUNT_RENEWAL,
      PRODUCT_EVENT.ACCOUNT_RETRY,
      PRODUCT_EVENT.ACCOUNT_FORCED_SIGN_OUT,
    ]);

    assert.equal(batches.length > 0, usageData);

    const events: ProductEvent[] = batches.flatMap((batch) => JSON.parse(batch).events);

    assert.deepEqual(
      events.flatMap(({ name, properties }) => {
        const { renewal_seconds: _seconds, ...told } = properties;

        return names.has(name) ? [[name, told]] : [];
      }),
      sent,
    );

    for (const secret of [...Object.values(PLANTED), "access-1", "refresh-1", "dev@example.com"])
      assert.equal(batches.join().includes(secret), false, secret);
  }).pipe(
    Effect.provide(FetchHttpClient.layer),
    Effect.provideService(FetchHttpClient.Fetch, service),
    Effect.provide([NodeFileSystem.layer, NodePath.layer]),
  );
});
