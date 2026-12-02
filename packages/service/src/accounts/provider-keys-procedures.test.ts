import assert from "node:assert/strict";
import { generateKeyPairSync, type KeyObject, randomUUID, sign } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import {
  listProviderKeyRows,
  setPlanStatus,
  setPlanUsage,
} from "@repo/database/models/provider-key-store";
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import {
  accountChatGptDeviceLogin,
  accountProviderKey,
} from "@repo/database/schemas/account-provider-key";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { CLIENT_HEADER, CLIENT_PLATFORM, HOSTED_API_VERSION } from "@repo/features/client-identity";
import {
  CHATGPT_DEVICE_LOGIN,
  type ChatGptDevicePollAnswer,
  type ChatGptDeviceStartAnswer,
  chatGptDevicePollAnswerSchema,
  chatGptDeviceStartAnswerSchema,
  FAST_ACCESS,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_REJECTION,
  PROVIDER_KEY_STATUS,
  type ProviderKeyProvider,
  type ProviderKeysAnswer,
  providerKeysAnswerSchema,
} from "@repo/features/provider-key-wire";
import { EXPERIMENT } from "@repo/settings";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import {
  HTTP_STATUS,
  jsonResponse,
  type RecordedRequest,
  recordingHttpClient,
} from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Cause, Clock, Effect, Layer, Logger, Option, Redacted, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { recordingProductAnalytics, SERVER_EVENT } from "../events/server-events.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { CODEX_DEVICE_OAUTH } from "./chatgpt-credentials.js";
import { CHATGPT_USAGE_URL } from "./chatgpt-usage.js";
import { providerKeysProcedures } from "./provider-keys-procedures.js";

/**
 * The account's own provider keys, answered by the procedures the way the
 * hosted oRPC route answers them, over a real dialect and a provider faked at its HTTP door:
 * a key is kept only once its provider accepts it, kept sealed, answered
 * only as a hint, and never logged, an Anthropic key with whether its
 * organization may run fast mode; the bearer names the account and
 * nothing else does.
 *
 * Synthetic accounts, bearers, and keys throughout; the key-encryption keys
 * are fixed bytes written for this file.
 */

const ORIGIN = "https://app.test";
const KEYS_PATH = "/api/account/provider-keys";

const KEK = {
  ONE: `1:${Buffer.alloc(32, 1).toString("base64")}`,
  OTHER: `1:${Buffer.alloc(32, 7).toString("base64")}`,
} as const;

const KEY = {
  ANTHROPIC: "sk-ant-api03-test-key-0000000000000000wxyz",
  OPENAI: "sk-proj-test-key-00000000000000000000abcd",
  CURSOR: "crsr_test-key-0000000000000000000000000mnop",
  // Note that Google's keys are built here, since a literal spelled as one reads as a leaked credential.
  GOOGLE: `${"AIza"}${"0".repeat(31)}qrst`,
  GOOGLE_UNKNOWN: `${"AIza"}${"0".repeat(31)}uvwx`,
} as const;

const PROVIDER_URL = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: "https://api.anthropic.com/v1/models?limit=1",
  [PROVIDER_KEY_PROVIDER.OPENAI]: "https://api.openai.com/v1/models",
} as const;

/** OpenAI's authorization server, which a ChatGPT plan's login and removal reach. */
const AUTH_ORIGIN = "https://auth.openai.com";
const REVOCATION_URL = `${AUTH_ORIGIN}/oauth/revoke`;
const DISCOVERY_URL = `${AUTH_ORIGIN}/.well-known/openid-configuration`;
const JWKS_URL = `${AUTH_ORIGIN}/.well-known/jwks.json`;

/** A signing key of the fake OpenAI's, generated for this file: its id, its private half, and its public half as a JWK. */
function signingKey(kid: string) {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const { kty = "", n = "", e = "" } = publicKey.export({ format: "jwk" });

  return { kid, privateKey, jwk: { kty, n, e, kid, alg: "RS256" } };
}

const OPENAI_KEY = signingKey("openai-key-1");

/** An RS256 JWT of the claims, signed by the key given and naming its id. */
function signedJwt(
  claims: Record<string, WireBoundaryInput>,
  key: { kid: string; privateKey: KeyObject },
) {
  const part = (value: WireBoundaryInput) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");

  const signed = `${part({ alg: "RS256", kid: key.kid, typ: "JWT" })}.${part(claims)}`;

  return `${signed}.${sign("RSA-SHA256", Buffer.from(signed), key.privateKey).toString("base64url")}`;
}

/** OpenAI's authorization server as a login and a removal reach it: discovery, the published keys, and a revocation that succeeds. */
const openAiAuth =
  () =>
  (request: RecordedRequest): Response => {
    if (request.url === DISCOVERY_URL) {
      return jsonResponse({ revocation_endpoint: REVOCATION_URL, jwks_uri: JWKS_URL });
    }

    if (request.url === JWKS_URL) return jsonResponse({ keys: [OPENAI_KEY.jwk] });

    return new Response(null, { status: HTTP_STATUS.OK });
  };

/** Where Anthropic is asked whether a key's organization may run fast mode. */
const FAST_CHECK_URL = "https://api.anthropic.com/v1/messages";

/** Anthropic's refusal of a fast request for an organization fast mode was never enabled for, as production met it. */
const FAST_LIMIT_ZERO = {
  type: "error",
  error: {
    type: "rate_limit_error",
    message:
      "This request would exceed your organization's rate limit of 0 fast mode input tokens per minute (model: claude-opus-5-5).",
  },
};

const NO_ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: undefined,
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
  /** The answer's bytes as they crossed, for what must never be in them. */
  readonly text: string;
}

/** What the fake provider answers a check with, per key; a key it does not know is refused. */
type ProviderAnswers = ReadonlyMap<string, number>;

const ACCEPTING: ProviderAnswers = new Map([
  [KEY.ANTHROPIC, HTTP_STATUS.OK],
  [KEY.OPENAI, HTTP_STATUS.OK],
  [KEY.CURSOR, HTTP_STATUS.OK],
  [KEY.GOOGLE, HTTP_STATUS.OK],
  // Note that Google answers a key it does not know with a 400, never a 401.
  [KEY.GOOGLE_UNKNOWN, HTTP_STATUS.BAD_REQUEST],
]);

/** The key a recorded check carried, read from whichever header its provider reads. */
function keyOf(headers: Headers): string {
  return (
    headers.get("x-api-key") ??
    headers.get("x-goog-api-key") ??
    headers.get("authorization")?.replace(/^Bearer /u, "") ??
    ""
  );
}

/** What a fast check asks Anthropic for: the model, at fast speed, for one token. */
const readFastCheck = Schema.decodeUnknownSync(
  Schema.Struct({ model: Schema.String, max_tokens: Schema.Number, speed: Schema.String }),
);

/** How the fake Anthropic answers a fast request, per key: run where the key is not named here. */
type FastAnswers = ReadonlyMap<string, Response>;

/** Two accounts behind their own bearers, a provider, and the procedures answering under the ring given. */
const openAccounts = (
  options: {
    ring?: string;
    provider?: ProviderAnswers;
    fast?: FastAnswers;
    /** OpenAI's authorization server, where a test reaches it. */
    auth?: (request: RecordedRequest) => Response;
    /** ChatGPT's usage endpoint, which refuses where a test does not answer it. */
    usage?: (request: RecordedRequest) => Response;
  } = {},
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

    for (const id of [owner, other]) {
      yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
    }

    const bearers = new Map([
      [`Bearer ${owner}`, owner],
      [`Bearer ${other}`, other],
    ]);

    const answers = options.provider ?? ACCEPTING;

    const provider = recordingHttpClient((request) =>
      new URL(request.url).origin === AUTH_ORIGIN
        ? (options.auth ?? openAiAuth())(request)
        : request.url === CHATGPT_USAGE_URL
          ? (options.usage?.(request) ?? jsonResponse({}, HTTP_STATUS.UNAUTHORIZED))
          : request.url === FAST_CHECK_URL
            ? (options.fast?.get(keyOf(request.headers))?.clone() ?? jsonResponse({}))
            : jsonResponse({}, answers.get(keyOf(request.headers)) ?? HTTP_STATUS.UNAUTHORIZED),
    );

    const logged: string[] = [];

    const procedures = providerKeysProcedures({
      resolveUserId: (incoming) =>
        Effect.succeed(
          Option.fromNullishOr(bearers.get(incoming.headers.get("authorization") ?? "")),
        ),
    });

    const ask = (request: Request, ring = options.ring) =>
      answer(procedures, request, { ring, provider: provider.layer, logged });

    return { owner, other, ask, checks: provider.requests, logged };
  });

const answer = (
  procedures: ReturnType<typeof providerKeysProcedures>,
  request: Request,
  seams: {
    readonly ring: string | undefined;
    readonly provider: ReturnType<typeof recordingHttpClient>["layer"];
    readonly logged: string[];
  },
) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    const environment: HostedEnvironmentValues = {
      ...NO_ENVIRONMENT,
      providerKeyEncryptionKeys: seams.ring === undefined ? undefined : Redacted.make(seams.ring),
    };

    // Every line the handler logs is kept, so the test can read what it says.
    const recorder = Logger.make(({ message, cause }) => {
      seams.logged.push(`${JSON.stringify(message)} ${Cause.pretty(cause)}`);
    });

    // The procedures run on oRPC's own fiber, so they are handed the test's clock and services.
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, client),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(HostedEnvironment, environment),
      seams.provider,
      ANALYTICS.layer,
      Logger.layer([recorder]),
    );

    const response = yield* hostedAnswer({ account: procedures }, services, request);
    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body, text } satisfies Answer;
  });

function request(
  userId: string | undefined,
  init: {
    method?: string;
    body?: WireBoundaryInput;
    query?: string;
    path?: string;
    /** The hosted API version the asking build names itself by; none, as a build from before the headers. */
    apiVersion?: number | undefined;
  } = {},
) {
  const url = new URL(init.path ?? KEYS_PATH, ORIGIN);

  if (init.query !== undefined) url.search = init.query;

  return new Request(url, {
    method: init.method ?? "GET",
    headers: {
      ...(userId === undefined ? undefined : { authorization: `Bearer ${userId}` }),
      ...(init.body === undefined ? undefined : { "content-type": "application/json" }),
      ...(init.apiVersion === undefined
        ? undefined
        : {
            [CLIENT_HEADER.CLIENT]: `${CLIENT_PLATFORM.DESKTOP}/1.0.0`,
            [CLIENT_HEADER.API_VERSION]: String(init.apiVersion),
          }),
    },
    ...(init.body === undefined ? undefined : { body: JSON.stringify(init.body) }),
  });
}

const save = (userId: string, provider: ProviderKeyProvider, key: string, apiVersion?: number) =>
  request(userId, { method: "PUT", body: { provider, key }, apiVersion });

/** A build that reads a Cursor key: every build the floor serves. */
const CURSOR_READ = HOSTED_API_VERSION;

/** The first build that reads a Gemini key, and the one before it. */
const GEMINI_READ = 12;
const BEFORE_GEMINI = GEMINI_READ - 1;

/** The account with its Cursor experiment on, as a builder of Cursor turns it on. */
const turnCursorOn = (userId: string) =>
  writeAccountPreferences(userId, { experiments: { [EXPERIMENT.CURSOR]: true } });

const remove = (userId: string, provider: string, kind?: string) =>
  request(userId, {
    method: "DELETE",
    query: kind === undefined ? `provider=${provider}` : `provider=${provider}&kind=${kind}`,
  });

const turnForAgents = (
  userId: string,
  forAgents: boolean,
  kind: string = PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
) =>
  request(userId, {
    method: "PATCH",
    body: { provider: PROVIDER_KEY_PROVIDER.ANTHROPIC, kind, forAgents },
  });

/** A Claude setup-token as `claude setup-token` prints one: an OAuth token's prefix, synthetic throughout. */
const SETUP_TOKEN = "sk-ant-oat01-test-setup-token-000000000000000000000000tokn";

const saveToken = (userId: string, provider: ProviderKeyProvider, key: string) =>
  request(userId, {
    method: "PUT",
    body: { provider, key, kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN },
  });

/** An ID token's claims as OpenAI issues them for Codex's client, expiring long after any test's clock. */
const ID_CLAIMS = {
  iss: AUTH_ORIGIN,
  aud: CODEX_DEVICE_OAUTH.CLIENT_ID,
  sub: "chatgpt-subject-0000",
  email: "person@example.test",
  exp: 4_000_000_000,
} as const;

/** A JWT of the claims with a signature nothing checks, as the service reads an access token's claims unsigned. */
function unsignedJwt(claims: Record<string, WireBoundaryInput>) {
  const part = (value: WireBoundaryInput) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");

  return `${part({ alg: "RS256", typ: "JWT" })}.${part(claims)}.unchecked-signature`;
}

const DEVICE_PATH = {
  START: "/api/account/chatgpt/device",
  POLL: "/api/account/chatgpt/device/poll",
  CANCEL: "/api/account/chatgpt/device/cancel",
} as const;

/** What the fake OpenAI holds of Codex's device-code login, synthetic throughout. */
const DEVICE = {
  AUTH_ID: "deviceauth-test-0000000000000000000000did",
  USER_CODE: "ABCD-1234",
  AUTHORIZATION_CODE: "test-authorization-code-0000000000000acd",
  CODE_VERIFIER: "test-code-verifier-000000000000000000000ver",
  REFRESH_TOKEN: "test-codex-refresh-token-00000000000000ref",
  WORKSPACE: "chatgpt-workspace-0000",
} as const;

/** The tokens Codex's exchange answers: an access token whose own expiry says when it lapses, and an ID token for Codex's client naming the workspace. */
const DEVICE_TOKENS = {
  access_token: unsignedJwt({
    iss: AUTH_ORIGIN,
    exp: 4_000_000_000,
    client_id: CODEX_DEVICE_OAUTH.CLIENT_ID,
  }),
  refresh_token: DEVICE.REFRESH_TOKEN,
  id_token: signedJwt(
    {
      ...ID_CLAIMS,
      [CODEX_DEVICE_OAUTH.AUTH_CLAIM]: {
        chatgpt_account_id: DEVICE.WORKSPACE,
        chatgpt_plan_type: "team",
      },
    },
    OPENAI_KEY,
  ),
} as const;

/** What a device login must never answer, log, or store in the clear. */
const DEVICE_SECRETS = [
  DEVICE.AUTH_ID,
  DEVICE.AUTHORIZATION_CODE,
  DEVICE.CODE_VERIFIER,
  DEVICE_TOKENS.access_token,
  DEVICE.REFRESH_TOKEN,
  DEVICE_TOKENS.id_token,
];

type State = { codePollStatus: number };

/**
 * OpenAI's device-code endpoints as Codex reaches them: a user code issued
 * with its interval as a string, a code poll answering whatever the test
 * sets (403 until the code is entered), and a token endpoint that exchanges
 * the one authorization code it issued; discovery and the published keys
 * beside them.
 */
function fakeDeviceAuth() {
  const state: State = { codePollStatus: HTTP_STATUS.FORBIDDEN };

  const auth = (request: RecordedRequest): Response => {
    if (request.url === CODEX_DEVICE_OAUTH.USER_CODE_URL) {
      return jsonResponse({
        device_auth_id: DEVICE.AUTH_ID,
        usercode: DEVICE.USER_CODE,
        interval: "5",
      });
    }

    if (request.url === CODEX_DEVICE_OAUTH.CODE_POLL_URL) {
      if (state.codePollStatus !== HTTP_STATUS.OK) return jsonResponse({}, state.codePollStatus);

      return jsonResponse({
        authorization_code: DEVICE.AUTHORIZATION_CODE,
        code_challenge: "test-code-challenge",
        code_verifier: DEVICE.CODE_VERIFIER,
      });
    }

    if (request.url === CODEX_DEVICE_OAUTH.TOKEN_URL) return jsonResponse(DEVICE_TOKENS);

    return openAiAuth()(request);
  };

  return { state, auth };
}

const startDevice = (userId: string) =>
  request(userId, { method: "POST", path: DEVICE_PATH.START });

const pollDevice = (userId: string, loginId: string) =>
  request(userId, { method: "POST", path: DEVICE_PATH.POLL, body: { loginId } });

const cancelDevice = (userId: string, loginId: string) =>
  request(userId, { method: "POST", path: DEVICE_PATH.CANCEL, body: { loginId } });

const removePlan = (userId: string) =>
  remove(userId, PROVIDER_KEY_PROVIDER.OPENAI, PROVIDER_KEY_KIND.CHATGPT_OAUTH);

/** A device start's answer as the wire reads it. */
function startOf(answered: Answer): ChatGptDeviceStartAnswer {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
  const read = readEither(chatGptDeviceStartAnswerSchema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's: ${read.failure.refusal}`);

  return read.success;
}

/** A device poll's or cancel's answer as the wire reads it. */
function pollOf(answered: Answer): ChatGptDevicePollAnswer {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
  const read = readEither(chatGptDevicePollAnswerSchema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's: ${read.failure.refusal}`);

  return read.success;
}

/** The account's plan connected through a device-code login, against a fake OpenAI whose code was entered. */
const connectPlan = <E, R>(
  ask: (request: Request) => Effect.Effect<Answer, E, R>,
  userId: string,
) =>
  Effect.gen(function* () {
    const { loginId } = startOf(yield* ask(startDevice(userId)));

    return pollOf(yield* ask(pollDevice(userId, loginId)));
  });

/** The answer as the wire reads it, failing the test where it is not the wire's. */
function keysOf(answered: Answer): ProviderKeysAnswer {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
  const read = readEither(providerKeysAnswerSchema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's: ${read.failure.refusal}`);

  return read.success;
}

const refusal = (status: number, error: string) => ({ status, body: { error } });

/** What the route counted, across the file; a test reads its own account's. */
const ANALYTICS = recordingProductAnalytics();

/** The providers the account was counted for saving a credential of, in order. */
const countedProviders = (userId: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === userId && event.name === SERVER_EVENT.PROVIDER_KEY_CREATE)
    .map((event) => event.properties);

it.layer(getTestDB())("the provider keys route", (it) => {
  it.effect(
    "a key the provider accepts is kept and answered as its hint, verified, at the instant it was saved, and never as itself",
    () =>
      Effect.gen(function* () {
        const { owner, ask, checks } = yield* openAccounts({ ring: KEK.ONE });
        yield* TestClock.adjust("1 hour");
        const savedAt = yield* Clock.currentTimeMillis;

        const saved = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, KEY.ANTHROPIC));
        const read = yield* ask(request(owner));

        const [kept] = keysOf(saved).keys;
        assert.deepEqual(keysOf(saved), {
          keys: [
            {
              provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
              hint: "sk-ant-…wxyz",
              addedAt: savedAt,
              status: PROVIDER_KEY_STATUS.VERIFIED,
              statusAt: savedAt,
              id: kept?.id,
              position: 0,
            },
          ],
        });
        assert.deepEqual(keysOf(read), keysOf(saved));

        for (const answered of [saved, read]) assert.ok(!answered.text.includes(KEY.ANTHROPIC));
        assert.deepEqual(countedProviders(owner), [{ provider: PROVIDER_KEY_PROVIDER.ANTHROPIC }]);
        assert.deepEqual(
          checks.map((check) => [check.url, keyOf(check.headers)]).sort(),
          [
            [FAST_CHECK_URL, KEY.ANTHROPIC],
            [PROVIDER_URL[PROVIDER_KEY_PROVIDER.ANTHROPIC], KEY.ANTHROPIC],
          ],
          "the provider is asked once whether it accepts the key and once about fast mode, with the key",
        );
      }),
  );

  it.effect(
    "an Anthropic key is kept with whether its organization runs fast mode: enabled where a fast request runs, not enabled at a fast limit of 0, and unsaid where the answer says neither; an OpenAI key is never asked",
    () =>
      Effect.gen(function* () {
        const notEnabled = "sk-ant-api03-no-fast-00000000000000000nfst";
        const unsaid = "sk-ant-api03-fast-500-0000000000000000f500";

        const options = {
          ring: KEK.ONE,
          provider: new Map([
            [KEY.ANTHROPIC, HTTP_STATUS.OK],
            [KEY.OPENAI, HTTP_STATUS.OK],
            [notEnabled, HTTP_STATUS.OK],
            [unsaid, HTTP_STATUS.OK],
          ]),
          fast: new Map([
            [notEnabled, jsonResponse(FAST_LIMIT_ZERO, 429)],
            [unsaid, jsonResponse({}, HTTP_STATUS.SERVER_ERROR)],
          ]),
        };

        const { owner, other, ask, checks } = yield* openAccounts(options);
        const later = yield* openAccounts(options);

        keysOf(yield* ask(save(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, KEY.ANTHROPIC)));
        keysOf(yield* ask(save(owner, PROVIDER_KEY_PROVIDER.OPENAI, KEY.OPENAI)));
        keysOf(yield* ask(save(other, PROVIDER_KEY_PROVIDER.ANTHROPIC, notEnabled)));
        keysOf(yield* later.ask(save(later.owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, unsaid)));

        const fastOf = (userId: string) =>
          Effect.map(listProviderKeyRows(userId, PROVIDER_KEY_KIND.API_KEY), (rows) =>
            rows.map((row) => [row.provider, row.fastAccess]),
          );

        assert.deepEqual(yield* fastOf(owner), [
          [PROVIDER_KEY_PROVIDER.ANTHROPIC, FAST_ACCESS.ENABLED],
          [PROVIDER_KEY_PROVIDER.OPENAI, null],
        ]);
        assert.deepEqual(yield* fastOf(other), [
          [PROVIDER_KEY_PROVIDER.ANTHROPIC, FAST_ACCESS.NOT_ENABLED],
        ]);
        assert.deepEqual(yield* fastOf(later.owner), [[PROVIDER_KEY_PROVIDER.ANTHROPIC, null]]);
        assert.ok(
          !checks.some(
            (check) => check.url === FAST_CHECK_URL && keyOf(check.headers) === KEY.OPENAI,
          ),
          "an OpenAI key is never sent to Anthropic",
        );

        const fastCheck = checks.find(
          (check) => check.url === FAST_CHECK_URL && keyOf(check.headers) === KEY.ANTHROPIC,
        );

        assert.equal(fastCheck?.headers.get("anthropic-beta"), "fast-mode-2026-02-01");
        const asked = yield* Effect.promise(() => new Response(fastCheck?.init.body).text());
        assert.deepEqual(readFastCheck(JSON.parse(asked)), {
          model: "claude-opus-5-5",
          max_tokens: 1,
          speed: "fast",
        });
      }),
  );

  it.effect("no column of the row holds the key, or its base64, in the clear", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { owner, ask } = yield* openAccounts({ ring: KEK.ONE });
      keysOf(yield* ask(save(owner, PROVIDER_KEY_PROVIDER.OPENAI, KEY.OPENAI)));

      const rows = yield* db
        .select()
        .from(accountProviderKey)
        .where(eq(accountProviderKey.userId, owner));

      assert.equal(rows.length, 1);
      const stored = JSON.stringify(rows);
      assert.ok(!stored.includes(KEY.OPENAI));
      assert.ok(!stored.includes(Buffer.from(KEY.OPENAI).toString("base64")));
    }),
  );

  it.effect(
    "a key the provider refuses, one it cannot be asked about, and one spelled as another provider's keep nothing and say why, and none is logged",
    () =>
      Effect.gen(function* () {
        const refused = "sk-ant-api03-refused-000000000000000000rfsd";
        const failing = "sk-proj-failing-0000000000000000000000fail";

        const { owner, ask, checks, logged } = yield* openAccounts({
          ring: KEK.ONE,
          provider: new Map([[failing, HTTP_STATUS.SERVER_ERROR]]),
        });

        yield* turnCursorOn(owner);
        const invalid = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, refused));
        const unreachable = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.OPENAI, failing));
        const misplaced = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.OPENAI, KEY.ANTHROPIC));
        const reversed = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, KEY.OPENAI));
        const toCursor = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.CURSOR, KEY.OPENAI));
        const fromCursor = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.OPENAI, KEY.CURSOR));

        assert.deepEqual(keysOf(invalid), { keys: [], rejected: PROVIDER_KEY_REJECTION.INVALID });
        assert.deepEqual(keysOf(unreachable), {
          keys: [],
          rejected: PROVIDER_KEY_REJECTION.UNREACHABLE,
        });
        assert.deepEqual(keysOf(misplaced), {
          keys: [],
          rejected: PROVIDER_KEY_REJECTION.WRONG_PROVIDER,
        });

        for (const answered of [reversed, toCursor, fromCursor]) {
          assert.deepEqual(keysOf(answered), {
            keys: [],
            rejected: PROVIDER_KEY_REJECTION.WRONG_PROVIDER,
          });
        }

        assert.ok(
          checks.every((check) => keyOf(check.headers) !== KEY.CURSOR),
          "a Cursor key is never sent to OpenAI",
        );
        assert.ok(
          checks.every((check) => keyOf(check.headers) !== KEY.ANTHROPIC),
          "an Anthropic key is never sent to OpenAI",
        );
        assert.ok(
          checks.every((check) => keyOf(check.headers) !== KEY.OPENAI),
          "an OpenAI key is never sent to Anthropic or Cursor, not even to ask about fast mode",
        );

        for (const key of [refused, failing, KEY.ANTHROPIC]) {
          assert.ok(
            logged.every((line) => !line.includes(key)),
            "no line logs a key",
          );

          for (const answered of [invalid, unreachable, misplaced]) {
            assert.ok(!answered.text.includes(key));
          }
        }
      }),
  );

  it.effect(
    "a Gemini key is refused unasked until a workspace the member is in turns Gemini on, and from a build before Gemini's; kept once checked with Google, and answered to Gemini's builds alone",
    () =>
      Effect.gen(function* () {
        const { owner, other, ask, checks } = yield* openAccounts({ ring: KEK.ONE });

        const invalidRequest = refusal(
          HOSTED_HTTP_STATUS.BAD_REQUEST,
          HOSTED_API_ERROR.INVALID_REQUEST,
        );

        const refusedOf = (answered: Answer) => ({ status: answered.status, body: answered.body });

        const off = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.GOOGLE, KEY.GOOGLE, GEMINI_READ));
        // Note that another member's workspace turning it on opens nothing to the owner.
        const elsewhere = yield* openWorkspace(other);
        yield* setWorkspaceExperiment({
          organizationId: elsewhere,
          experiment: EXPERIMENT.GEMINI,
          on: true,
          by: other,
        });

        const notTheirs = yield* ask(
          save(owner, PROVIDER_KEY_PROVIDER.GOOGLE, KEY.GOOGLE, GEMINI_READ),
        );

        const workspace = yield* openWorkspace(owner);
        yield* setWorkspaceExperiment({
          organizationId: workspace,
          experiment: EXPERIMENT.GEMINI,
          on: true,
          by: owner,
        });

        const olderBuild = yield* ask(
          save(owner, PROVIDER_KEY_PROVIDER.GOOGLE, KEY.GOOGLE, BEFORE_GEMINI),
        );

        assert.deepEqual(refusedOf(off), invalidRequest);
        assert.deepEqual(refusedOf(notTheirs), invalidRequest);
        assert.deepEqual(refusedOf(olderBuild), invalidRequest);
        assert.equal(checks.length, 0, "Google is never asked about a key it may not keep");

        const unknown = yield* ask(
          save(owner, PROVIDER_KEY_PROVIDER.GOOGLE, KEY.GOOGLE_UNKNOWN, GEMINI_READ),
        );

        const kept = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.GOOGLE, KEY.GOOGLE, GEMINI_READ));

        assert.equal(keysOf(unknown).rejected, PROVIDER_KEY_REJECTION.INVALID);
        assert.deepEqual(
          checks.map((check) => [new URL(check.url).origin, check.headers.get("x-goog-api-key")]),
          [
            ["https://generativelanguage.googleapis.com", KEY.GOOGLE_UNKNOWN],
            ["https://generativelanguage.googleapis.com", KEY.GOOGLE],
          ],
        );
        assert.deepEqual(
          keysOf(kept).keys.map((key) => [key.provider, key.status]),
          [[PROVIDER_KEY_PROVIDER.GOOGLE, PROVIDER_KEY_STATUS.VERIFIED]],
        );
        assert.deepEqual(
          keysOf(yield* ask(request(owner, { apiVersion: BEFORE_GEMINI }))).keys,
          [],
        );
      }),
  );

  it.effect(
    "a Cursor key is refused as an invalid request, unasked and unkept, until the account turns Cursor on, and kept once it has",
    () =>
      Effect.gen(function* () {
        const { owner, ask, checks } = yield* openAccounts({ ring: KEK.ONE });

        const refused = yield* ask(
          save(owner, PROVIDER_KEY_PROVIDER.CURSOR, KEY.CURSOR, CURSOR_READ),
        );

        assert.deepEqual(
          { status: refused.status, body: refused.body },
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.deepEqual(checks, [], "Cursor is never asked about a key it may not keep");
        assert.deepEqual(keysOf(yield* ask(request(owner, { apiVersion: CURSOR_READ }))).keys, []);

        yield* turnCursorOn(owner);

        const kept = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.CURSOR, KEY.CURSOR, CURSOR_READ));

        assert.deepEqual(
          keysOf(kept).keys.map((key) => [key.provider, key.status]),
          [[PROVIDER_KEY_PROVIDER.CURSOR, PROVIDER_KEY_STATUS.VERIFIED]],
        );
      }),
  );

  it.effect(
    "a save adds a key at the bottom of its provider's keys or replaces the one it names in place, a rename names one, and a removal takes one out, for the bearer's account alone",
    () =>
      Effect.gen(function* () {
        const second = "sk-ant-api03-second-key-000000000000000scnd";
        const replacement = "sk-ant-api03-replacement-00000000000000repl";

        const { owner, other, ask } = yield* openAccounts({
          ring: KEK.ONE,
          provider: new Map([
            ...ACCEPTING,
            [second, HTTP_STATUS.OK],
            [replacement, HTTP_STATUS.OK],
          ]),
        });

        keysOf(yield* ask(save(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, KEY.ANTHROPIC)));
        keysOf(yield* ask(save(owner, PROVIDER_KEY_PROVIDER.OPENAI, KEY.OPENAI)));
        const added = keysOf(yield* ask(save(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, second)));
        const [firstId, secondId] = added.keys.map((key) => key.id ?? "");
        yield* TestClock.adjust("1 day");

        const replaced = keysOf(
          yield* ask(
            request(owner, {
              method: "PUT",
              body: {
                provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
                key: replacement,
                subscriptionId: firstId ?? "",
              },
            }),
          ),
        );

        const named = (userId: string, id: string) =>
          ask(
            request(userId, {
              method: "PUT",
              path: "/api/account/provider-keys/label",
              body: {
                provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
                kind: PROVIDER_KEY_KIND.API_KEY,
                subscriptionId: id,
                label: "Team credits",
              },
            }),
          );

        const removing = (userId: string, id: string) =>
          request(userId, {
            method: "DELETE",
            query: `provider=${PROVIDER_KEY_PROVIDER.ANTHROPIC}&subscriptionId=${id}`,
          });

        const othersRead = keysOf(yield* ask(request(other)));
        const othersRename = keysOf(yield* named(other, secondId ?? ""));
        const othersRemoval = keysOf(yield* ask(removing(other, secondId ?? "")));
        const renamed = keysOf(yield* named(owner, secondId ?? ""));
        const removed = keysOf(yield* ask(removing(owner, firstId ?? "")));

        assert.deepEqual(
          replaced.keys.map(({ provider, hint, id }) => [provider, hint, id]),
          [
            [PROVIDER_KEY_PROVIDER.ANTHROPIC, "sk-ant-…repl", firstId],
            [PROVIDER_KEY_PROVIDER.ANTHROPIC, "sk-ant-…scnd", secondId],
            [PROVIDER_KEY_PROVIDER.OPENAI, "sk-proj-…abcd", replaced.keys[2]?.id],
          ],
        );
        assert.deepEqual(othersRead.keys, [], "another account holds none");
        assert.deepEqual(othersRename.keys, [], "another account names none of the owner's");
        assert.deepEqual(othersRemoval.keys, [], "another account removes none of the owner's");
        assert.deepEqual(
          renamed.keys.map(({ hint, label }) => [hint, label]),
          [
            ["sk-ant-…repl", undefined],
            ["sk-ant-…scnd", "Team credits"],
            ["sk-proj-…abcd", undefined],
          ],
        );
        assert.deepEqual(
          removed.keys.map(({ hint }) => hint),
          ["sk-ant-…scnd", "sk-proj-…abcd"],
        );
      }),
  );

  it.effect(
    "a deployment without a ring, or with one it cannot read, is unavailable, and the log names the shape and never the value",
    () =>
      Effect.gen(function* () {
        const malformed = "1:not-a-key-at-all";
        const { owner, ask, logged } = yield* openAccounts();

        const none = yield* ask(request(owner));

        const unreadable = yield* ask(
          save(owner, PROVIDER_KEY_PROVIDER.OPENAI, KEY.OPENAI),
          malformed,
        );

        const unavailable = refusal(
          HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
          HOSTED_API_ERROR.UNAVAILABLE,
        );

        assert.deepEqual({ status: none.status, body: none.body }, unavailable);
        assert.deepEqual({ status: unreadable.status, body: unreadable.body }, unavailable);
        assert.ok(logged.length > 0);
        assert.ok(logged.every((line) => !line.includes(malformed) && !line.includes(KEY.OPENAI)));
      }),
  );

  it.effect(
    "a body that is no save, a removal naming no provider, a bearer that names no account, and a method the path does not answer are refused",
    () =>
      Effect.gen(function* () {
        const { owner, ask } = yield* openAccounts({ ring: KEK.ONE });
        const ofAnswer = (answered: Answer) => ({ status: answered.status, body: answered.body });
        const invalid = refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST);

        assert.deepEqual(
          ofAnswer(
            yield* ask(
              request(owner, { method: "PUT", body: { provider: "mistral", key: KEY.OPENAI } }),
            ),
          ),
          invalid,
        );
        assert.deepEqual(
          ofAnswer(yield* ask(save(owner, PROVIDER_KEY_PROVIDER.OPENAI, "sk-short"))),
          invalid,
        );
        assert.deepEqual(ofAnswer(yield* ask(remove(owner, "mistral"))), invalid);
        assert.deepEqual(
          ofAnswer(yield* ask(request(undefined))),
          refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
        );
        assert.deepEqual(
          ofAnswer(yield* ask(request(owner, { method: "POST" }))),
          refusal(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED, HOSTED_API_ERROR.METHOD_NOT_ALLOWED),
        );
      }),
  );

  it.effect(
    "a save whose stated length is past a save's bound is refused as too large, and an unsigned one whatever it carries as unsigned",
    () =>
      Effect.gen(function* () {
        const { owner, ask, checks } = yield* openAccounts({ ring: KEK.ONE });
        const ofAnswer = (answered: Answer) => ({ status: answered.status, body: answered.body });

        const body = JSON.stringify({
          provider: PROVIDER_KEY_PROVIDER.OPENAI,
          key: "k".repeat(2_100),
        });

        const stated = (userId: string) =>
          new Request(new URL(KEYS_PATH, ORIGIN), {
            method: "PUT",
            headers: {
              authorization: `Bearer ${userId}`,
              "content-type": "application/json",
              "content-length": String(Buffer.byteLength(body)),
            },
            body,
          });

        assert.deepEqual(
          ofAnswer(yield* ask(stated(owner))),
          refusal(HOSTED_HTTP_STATUS.PAYLOAD_TOO_LARGE, HOSTED_API_ERROR.REQUEST_TOO_LARGE),
        );
        assert.deepEqual(
          ofAnswer(yield* ask(request(undefined, { method: "PUT", body: { nope: true } }))),
          refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
        );
        assert.deepEqual(checks, []);
      }),
  );
  it.effect(
    "a Claude setup-token is kept sealed and unverified as a subscription beside the keys, never sent to a provider, answered or logged, and removed by its kind for the bearer's account alone",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const { owner, other, ask, checks, logged } = yield* openAccounts({ ring: KEK.ONE });
        yield* TestClock.adjust("1 hour");
        const savedAt = yield* Clock.currentTimeMillis;

        const saved = yield* ask(saveToken(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, SETUP_TOKEN));
        const othersRead = keysOf(yield* ask(request(other)));

        const othersRemoval = keysOf(
          yield* ask(
            remove(other, PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
          ),
        );

        const keyRemoval = keysOf(yield* ask(remove(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC)));

        const stored = JSON.stringify(
          yield* db.select().from(accountProviderKey).where(eq(accountProviderKey.userId, owner)),
        );

        const removed = keysOf(
          yield* ask(
            remove(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
          ),
        );

        const subscription = {
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
          hint: "sk-ant-…tokn",
          addedAt: savedAt,
          status: PROVIDER_KEY_STATUS.UNVERIFIED,
          statusAt: savedAt,
          forAgents: true,
          id: keysOf(saved).subscriptions?.[0]?.id ?? "",
          position: 0,
        };

        assert.deepEqual(keysOf(saved), { keys: [], subscriptions: [subscription] });
        assert.deepEqual(countedProviders(owner), [{ provider: PROVIDER_KEY_PROVIDER.ANTHROPIC }]);
        assert.deepEqual(othersRead, { keys: [] }, "another account reads none of it");
        assert.deepEqual(othersRemoval, { keys: [] }, "another account removes none of it");
        assert.deepEqual(
          keyRemoval,
          { keys: [], subscriptions: [subscription] },
          "a removal naming no kind takes an API key and leaves the subscription",
        );
        assert.deepEqual(removed, { keys: [] });
        assert.deepEqual(checks, [], "no provider is asked about a setup-token");
        assert.ok(!saved.text.includes(SETUP_TOKEN));
        assert.ok(!stored.includes(SETUP_TOKEN));
        assert.ok(!stored.includes(Buffer.from(SETUP_TOKEN).toString("base64")));
        assert.ok(logged.every((line) => !line.includes(SETUP_TOKEN)));
      }),
  );

  it.effect(
    "a setup-token is kept beside an Anthropic API key and an API key beside a setup-token, each removed by its own kind, one pasted as the terminal wraps it is kept whole, and one spelled as no setup-token or saved for OpenAI keeps nothing",
    () =>
      Effect.gen(function* () {
        const { owner, other, ask, checks, logged } = yield* openAccounts({ ring: KEK.ONE });
        keysOf(yield* ask(save(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, KEY.ANTHROPIC)));
        keysOf(yield* ask(saveToken(other, PROVIDER_KEY_PROVIDER.ANTHROPIC, SETUP_TOKEN)));
        const checksBefore = checks.length;

        const tokenBesideKey = keysOf(
          yield* ask(saveToken(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, SETUP_TOKEN)),
        );

        const checksAfterToken = checks.length;

        const keyBesideToken = keysOf(
          yield* ask(save(other, PROVIDER_KEY_PROVIDER.ANTHROPIC, KEY.ANTHROPIC)),
        );

        const checksAfterKey = checks.length;

        const tokenRemoved = keysOf(
          yield* ask(
            remove(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
          ),
        );

        const keyRemoved = keysOf(yield* ask(remove(other, PROVIDER_KEY_PROVIDER.ANTHROPIC)));

        const apiKeyAsToken = keysOf(
          yield* ask(saveToken(other, PROVIDER_KEY_PROVIDER.ANTHROPIC, KEY.ANTHROPIC)),
        );

        const forOpenAi = keysOf(
          yield* ask(saveToken(owner, PROVIDER_KEY_PROVIDER.OPENAI, SETUP_TOKEN)),
        );

        // Note that `claude setup-token` wraps its token at the terminal's width, so a copy carries a line break and indent.
        const wrapped = keysOf(
          yield* ask(
            saveToken(
              other,
              PROVIDER_KEY_PROVIDER.ANTHROPIC,
              `${SETUP_TOKEN.slice(0, 30)}\n  ${SETUP_TOKEN.slice(30)}`,
            ),
          ),
        );

        const keyHints = (answer: typeof tokenBesideKey) =>
          answer.keys.map(({ provider, hint }) => [provider, hint]);

        const tokenHints = (answer: typeof tokenBesideKey) =>
          answer.subscriptions?.map(({ provider, kind, hint }) => [provider, kind, hint]);

        const anthropicKey = [[PROVIDER_KEY_PROVIDER.ANTHROPIC, "sk-ant-…wxyz"]];

        const anthropicToken = [
          [PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN, "sk-ant-…tokn"],
        ];

        assert.equal(tokenBesideKey.rejected, undefined);
        assert.deepEqual(keyHints(tokenBesideKey), anthropicKey);
        assert.deepEqual(tokenHints(tokenBesideKey), anthropicToken);
        assert.equal(checksAfterToken, checksBefore, "no provider is asked about a setup-token");
        assert.equal(keyBesideToken.rejected, undefined);
        assert.ok(checksAfterKey > checksAfterToken, "the API key is checked with its provider");
        assert.deepEqual(keyHints(keyBesideToken), anthropicKey);
        assert.deepEqual(tokenHints(keyBesideToken), anthropicToken);
        assert.deepEqual(keyHints(tokenRemoved), anthropicKey, "the API key outlives the token");
        assert.equal(tokenRemoved.subscriptions, undefined);
        assert.deepEqual(keyRemoved.keys, [], "the token outlives the API key");
        assert.deepEqual(tokenHints(keyRemoved), anthropicToken);
        assert.deepEqual(apiKeyAsToken.rejected, PROVIDER_KEY_REJECTION.INVALID);
        assert.deepEqual(apiKeyAsToken.subscriptions, keyRemoved.subscriptions);
        assert.deepEqual(forOpenAi.rejected, PROVIDER_KEY_REJECTION.WRONG_PROVIDER);
        assert.equal(forOpenAi.subscriptions, undefined);
        assert.equal(wrapped.rejected, undefined);
        assert.deepEqual(tokenHints(wrapped), anthropicToken);
        assert.ok(logged.every((line) => !line.includes(SETUP_TOKEN)));
      }),
  );

  it.effect(
    "a connected plan's default for coding agents is turned by its bearer's account alone and answered on its subscription; a plan the account does not hold, or an API key, changes nothing",
    () =>
      Effect.gen(function* () {
        const { owner, other, ask } = yield* openAccounts({ ring: KEK.ONE });
        keysOf(yield* ask(saveToken(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, SETUP_TOKEN)));
        keysOf(yield* ask(saveToken(other, PROVIDER_KEY_PROVIDER.ANTHROPIC, SETUP_TOKEN)));

        const defaults = (answer: ReturnType<typeof keysOf>) =>
          answer.subscriptions?.map(({ kind, forAgents }) => [kind, forAgents]);

        const off = keysOf(yield* ask(turnForAgents(owner, false)));
        const othersRead = keysOf(yield* ask(request(other)));
        const backOn = keysOf(yield* ask(turnForAgents(owner, true)));
        keysOf(
          yield* ask(
            remove(other, PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
          ),
        );
        const noPlan = keysOf(yield* ask(turnForAgents(other, false)));
        const apiKey = yield* ask(turnForAgents(owner, false, PROVIDER_KEY_KIND.API_KEY));

        const token = PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN;
        assert.deepEqual(defaults(off), [[token, false]]);
        assert.deepEqual(defaults(othersRead), [[token, true]], "another account's stands");
        assert.deepEqual(defaults(backOn), [[token, true]]);
        assert.deepEqual(noPlan, { keys: [] }, "a plan not held is turned nowhere");
        assert.equal(apiKey.status, 400, "an API key carries no default");
      }),
  );

  it.effect("setup-token saves are braked with key saves, ten an hour per account", () =>
    Effect.gen(function* () {
      const { owner, other, ask } = yield* openAccounts({ ring: KEK.ONE });

      for (let attempt = 0; attempt < 10; attempt += 1) {
        keysOf(yield* ask(saveToken(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, SETUP_TOKEN)));
      }

      const braked = keysOf(
        yield* ask(saveToken(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, SETUP_TOKEN)),
      );

      const othersSave = keysOf(
        yield* ask(saveToken(other, PROVIDER_KEY_PROVIDER.ANTHROPIC, SETUP_TOKEN)),
      );

      assert.equal(braked.rejected, PROVIDER_KEY_REJECTION.TOO_MANY_TRIES);
      assert.equal(othersSave.rejected, undefined);
    }),
  );

  it.effect(
    "a plan's reached limit is answered with its reset until the reset passes, then as verified, with no write between",
    () =>
      Effect.gen(function* () {
        const device = fakeDeviceAuth();
        device.state.codePollStatus = HTTP_STATUS.OK;
        const { owner, ask } = yield* openAccounts({ ring: KEK.ONE, auth: device.auth });
        yield* TestClock.adjust("1 hour");
        yield* connectPlan(ask, owner);
        const [plan] = yield* listProviderKeyRows(owner, PROVIDER_KEY_KIND.CHATGPT_OAUTH);
        assert.ok(plan, "the plan is connected");
        const now = new Date(yield* Clock.currentTimeMillis);
        const resetsAt = new Date(now.getTime() + 30 * 60_000);
        yield* setPlanStatus(
          owner,
          PROVIDER_KEY_PROVIDER.OPENAI,
          PROVIDER_KEY_KIND.CHATGPT_OAUTH,
          PROVIDER_KEY_STATUS.LIMIT_REACHED,
          resetsAt,
          now,
          now,
          plan.id,
        );

        const standing = (read: Answer) =>
          keysOf(read).subscriptions?.map(({ status, limitResetsAt }) => ({
            status,
            limitResetsAt,
          }));

        const limited = standing(yield* ask(request(owner)));
        yield* TestClock.adjust("31 minutes");
        const lifted = standing(yield* ask(request(owner)));

        assert.deepEqual(limited, [
          { status: PROVIDER_KEY_STATUS.LIMIT_REACHED, limitResetsAt: resetsAt.getTime() },
        ]);
        assert.deepEqual(lifted, [
          { status: PROVIDER_KEY_STATUS.VERIFIED, limitResetsAt: undefined },
        ]);
      }),
  );

  it.effect(
    "a plan's usage windows are answered as last heard, the shortest first, each until its own window resets",
    () =>
      Effect.gen(function* () {
        const device = fakeDeviceAuth();
        device.state.codePollStatus = HTTP_STATUS.OK;
        const { owner, ask } = yield* openAccounts({ ring: KEK.ONE, auth: device.auth });
        yield* TestClock.adjust("1 hour");
        yield* connectPlan(ask, owner);
        const [plan] = yield* listProviderKeyRows(owner, PROVIDER_KEY_KIND.CHATGPT_OAUTH);
        assert.ok(plan, "the plan is connected");
        const now = new Date(yield* Clock.currentTimeMillis);
        const session = { usedPercent: 42, windowMins: 300, resetsAt: now.getTime() + 30 * 60_000 };

        const week = {
          usedPercent: 18,
          windowMins: 10_080,
          resetsAt: now.getTime() + 3 * 86_400_000,
        };

        for (const window of [week, session]) {
          yield* setPlanUsage(
            owner,
            PROVIDER_KEY_PROVIDER.OPENAI,
            PROVIDER_KEY_KIND.CHATGPT_OAUTH,
            window,
            now,
            now,
            plan.id,
          );
        }

        const usage = (read: Answer) =>
          keysOf(read).subscriptions?.map((plan) => [plan.usage, plan.usageWindows]);

        const heard = usage(yield* ask(request(owner)));
        yield* TestClock.adjust("31 minutes");
        const reset = usage(yield* ask(request(owner)));

        assert.deepEqual(heard, [[session, [session, week]]]);
        assert.deepEqual(reset, [[week, [week]]]);
      }),
  );

  it.effect(
    "a read of the keys asks ChatGPT for a plan's usage with its token and workspace where its reading is due, and keeps both windows it answers",
    () =>
      Effect.gen(function* () {
        const device = fakeDeviceAuth();
        device.state.codePollStatus = HTTP_STATUS.OK;
        const resetsAt = { session: 1_800_000_000, week: 1_800_400_000 };

        const { owner, ask, checks } = yield* openAccounts({
          ring: KEK.ONE,
          auth: device.auth,
          usage: () =>
            jsonResponse({
              plan_type: "team",
              rate_limit: {
                allowed: true,
                limit_reached: false,
                primary_window: {
                  used_percent: 12,
                  limit_window_seconds: 18_000,
                  reset_after_seconds: 0,
                  reset_at: resetsAt.session,
                },
                secondary_window: {
                  used_percent: 64,
                  limit_window_seconds: 604_800,
                  reset_after_seconds: 0,
                  reset_at: resetsAt.week,
                },
              },
            }),
        });

        yield* connectPlan(ask, owner);
        const asked = () => checks.filter((check) => check.url === CHATGPT_USAGE_URL);

        const first = keysOf(yield* ask(request(owner))).subscriptions?.[0]?.usageWindows;
        // A reading heard inside five minutes is not asked for again.
        yield* ask(request(owner));

        assert.deepEqual(first, [
          { usedPercent: 12, windowMins: 300, resetsAt: resetsAt.session * 1000 },
          { usedPercent: 64, windowMins: 10_080, resetsAt: resetsAt.week * 1000 },
        ]);
        assert.deepEqual(
          asked().map((check) => [check.authorization, check.headers.get("chatgpt-account-id")]),
          [[`Bearer ${DEVICE_TOKENS.access_token}`, DEVICE.WORKSPACE]],
        );
      }),
  );

  it.effect(
    "a ChatGPT that refuses a plan's usage is asked once in five minutes, not on every read of the keys",
    () =>
      Effect.gen(function* () {
        const device = fakeDeviceAuth();
        device.state.codePollStatus = HTTP_STATUS.OK;
        const { owner, ask, checks } = yield* openAccounts({ ring: KEK.ONE, auth: device.auth });
        yield* connectPlan(ask, owner);
        const asked = () => checks.filter((check) => check.url === CHATGPT_USAGE_URL).length;

        yield* ask(request(owner));
        yield* ask(request(owner));
        const whileRefused = asked();
        yield* TestClock.adjust("5 minutes");
        yield* ask(request(owner));

        assert.deepEqual([whileRefused, asked()], [1, 2]);
      }),
  );

  it.effect(
    "a refresh asks for a Codex plan's usage however fresh its reading, and asks nothing for a plan another account holds",
    () =>
      Effect.gen(function* () {
        const device = fakeDeviceAuth();
        device.state.codePollStatus = HTTP_STATUS.OK;

        const { owner, other, ask, checks } = yield* openAccounts({
          ring: KEK.ONE,
          auth: device.auth,
        });

        yield* connectPlan(ask, owner);
        const asked = () => checks.filter((check) => check.url === CHATGPT_USAGE_URL).length;
        const planId = keysOf(yield* ask(request(owner))).subscriptions?.[0]?.id ?? "";

        const refresh = (userId: string) =>
          ask(
            request(userId, {
              method: "POST",
              path: "/api/account/provider-keys/usage",
              body: { subscriptionId: planId },
            }),
          );

        yield* refresh(owner);
        const byOwner = asked();
        yield* refresh(other);

        assert.deepEqual([byOwner, asked()], [2, 2]);
      }),
  );

  it.effect(
    "a read of a Codex plan's usage that shows room lifts a limit a turn wrote with no reset named, and one that shows a window spent keeps it",
    () =>
      Effect.gen(function* () {
        const standingAfter = (sessionUsedPercent: number) =>
          Effect.gen(function* () {
            const device = fakeDeviceAuth();
            device.state.codePollStatus = HTTP_STATUS.OK;

            const window = (usedPercent: number, seconds: number) => ({
              used_percent: usedPercent,
              limit_window_seconds: seconds,
              reset_after_seconds: 0,
              reset_at: 1_800_000_000,
            });

            const { owner, ask } = yield* openAccounts({
              ring: KEK.ONE,
              auth: device.auth,
              usage: () =>
                jsonResponse({
                  rate_limit: {
                    primary_window: window(sessionUsedPercent, 18_000),
                    secondary_window: window(40, 604_800),
                  },
                }),
            });

            yield* connectPlan(ask, owner);
            const [plan] = yield* listProviderKeyRows(owner, PROVIDER_KEY_KIND.CHATGPT_OAUTH);
            assert.ok(plan, "the plan is connected");
            yield* TestClock.adjust("5 minutes");
            const now = new Date(yield* Clock.currentTimeMillis);
            // A turn that met the limit before Codex reported a reset names none, so no reset lifts it.
            yield* setPlanStatus(
              owner,
              PROVIDER_KEY_PROVIDER.OPENAI,
              PROVIDER_KEY_KIND.CHATGPT_OAUTH,
              PROVIDER_KEY_STATUS.LIMIT_REACHED,
              undefined,
              now,
              now,
              plan.id,
            );

            return keysOf(yield* ask(request(owner))).subscriptions?.[0]?.status;
          });

        assert.equal(yield* standingAfter(12), PROVIDER_KEY_STATUS.VERIFIED);
        assert.equal(yield* standingAfter(100), PROVIDER_KEY_STATUS.LIMIT_REACHED);
      }),
  );

  it.effect(
    "a Claude plan's refresh that goes through lifts the limit a turn wrote before its named reset, and one Anthropic answers 429 keeps it",
    () =>
      Effect.gen(function* () {
        const standingAfter = (status: number) =>
          Effect.gen(function* () {
            const { owner, ask } = yield* openAccounts({
              ring: KEK.ONE,
              fast: new Map([[SETUP_TOKEN, new Response("{}", { status })]]),
            });

            yield* ask(saveToken(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, SETUP_TOKEN));
            const planId = keysOf(yield* ask(request(owner))).subscriptions?.[0]?.id ?? "";
            const now = new Date(yield* Clock.currentTimeMillis);
            const resetsAt = new Date(now.getTime() + 3 * 24 * 60 * 60_000);
            yield* setPlanStatus(
              owner,
              PROVIDER_KEY_PROVIDER.ANTHROPIC,
              PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
              PROVIDER_KEY_STATUS.LIMIT_REACHED,
              resetsAt,
              now,
              now,
              planId,
            );

            const refreshed = keysOf(
              yield* ask(
                request(owner, {
                  method: "POST",
                  path: "/api/account/provider-keys/usage",
                  body: { subscriptionId: planId },
                }),
              ),
            ).subscriptions?.[0];

            return {
              status: refreshed?.status,
              lifted: refreshed?.limitResetsAt === undefined,
            };
          });

        assert.deepEqual(yield* standingAfter(200), {
          status: PROVIDER_KEY_STATUS.VERIFIED,
          lifted: true,
        });
        assert.deepEqual(yield* standingAfter(429), {
          status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
          lifted: false,
        });
      }),
  );

  it.effect(
    "a Claude plan's refresh reads its 5-hour and weekly windows from the headers Anthropic answers a one-token quota check with, a 429 at its limit included",
    () =>
      Effect.gen(function* () {
        const resetsAt = { session: 1_800_000_000, week: 1_800_400_000 };

        const limited = new Response("{}", {
          status: 429,
          headers: {
            "anthropic-ratelimit-unified-5h-utilization": "1.0",
            "anthropic-ratelimit-unified-5h-reset": String(resetsAt.session),
            "anthropic-ratelimit-unified-7d-utilization": "0.25",
            "anthropic-ratelimit-unified-7d-reset": String(resetsAt.week),
          },
        });

        const { owner, ask, checks } = yield* openAccounts({
          ring: KEK.ONE,
          fast: new Map([[SETUP_TOKEN, limited]]),
        });

        yield* ask(saveToken(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, SETUP_TOKEN));
        const planId = keysOf(yield* ask(request(owner))).subscriptions?.[0]?.id ?? "";

        const refreshed = keysOf(
          yield* ask(
            request(owner, {
              method: "POST",
              path: "/api/account/provider-keys/usage",
              body: { subscriptionId: planId },
            }),
          ),
        );

        const probe = checks.find((check) => check.url === FAST_CHECK_URL);

        assert.deepEqual(refreshed.subscriptions?.[0]?.usageWindows, [
          { usedPercent: 100, windowMins: 300, resetsAt: resetsAt.session * 1000 },
          { usedPercent: 25, windowMins: 10_080, resetsAt: resetsAt.week * 1000 },
        ]);
        assert.equal(probe?.authorization, `Bearer ${SETUP_TOKEN}`);
      }),
  );

  it.effect(
    "removing the ChatGPT plan revokes its refresh token at OpenAI first and answers whether OpenAI confirmed it",
    () =>
      Effect.gen(function* () {
        let revocationStatus: number = HTTP_STATUS.OK;
        const device = fakeDeviceAuth();
        device.state.codePollStatus = HTTP_STATUS.OK;

        const { owner, ask, checks } = yield* openAccounts({
          ring: KEK.ONE,
          auth: (incoming) =>
            incoming.url === REVOCATION_URL
              ? new Response(null, { status: revocationStatus })
              : device.auth(incoming),
        });

        yield* connectPlan(ask, owner);

        const removed = keysOf(yield* ask(removePlan(owner)));
        const revocation = checks.find((check) => check.url === REVOCATION_URL);

        const form = new URLSearchParams(
          yield* Effect.promise(() => new Response(revocation?.init.body).text()),
        );

        assert.deepEqual(removed, { keys: [] });
        assert.deepEqual(
          [form.get("token"), form.get("token_type_hint"), form.get("client_id")],
          [DEVICE.REFRESH_TOKEN, "refresh_token", CODEX_DEVICE_OAUTH.CLIENT_ID],
        );

        yield* connectPlan(ask, owner);
        revocationStatus = HTTP_STATUS.BAD_REQUEST;
        assert.deepEqual(keysOf(yield* ask(removePlan(owner))), {
          keys: [],
          revocationUnconfirmed: true,
        });
      }),
  );

  it.effect(
    "a device-code login polled before its code is entered is pending, then connects the account's plan sealed under the ChatGPT hint, and answers connected again",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const device = fakeDeviceAuth();

        const { owner, ask, checks, logged } = yield* openAccounts({
          ring: KEK.ONE,
          auth: device.auth,
        });

        const startedAt = yield* Clock.currentTimeMillis;

        const startedAnswer = yield* ask(startDevice(owner));
        const started = startOf(startedAnswer);
        const pending = pollOf(yield* ask(pollDevice(owner, started.loginId)));
        device.state.codePollStatus = HTTP_STATUS.OK;
        const connectedAnswer = yield* ask(pollDevice(owner, started.loginId));
        const connected = pollOf(connectedAnswer);
        const again = pollOf(yield* ask(pollDevice(owner, started.loginId)));

        assert.deepEqual(
          { ...started, loginId: "" },
          {
            loginId: "",
            userCode: DEVICE.USER_CODE,
            verificationUrl: "https://auth.openai.com/codex/device",
            intervalSeconds: 5,
            expiresAt: startedAt + 15 * 60_000,
          },
        );
        assert.deepEqual(pending, { outcome: CHATGPT_DEVICE_LOGIN.PENDING });
        assert.equal(connected.outcome, CHATGPT_DEVICE_LOGIN.CONNECTED);
        assert.deepEqual(connected.keys?.subscriptions, [
          {
            provider: PROVIDER_KEY_PROVIDER.OPENAI,
            kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
            hint: "ChatGPT",
            addedAt: startedAt,
            status: PROVIDER_KEY_STATUS.UNVERIFIED,
            statusAt: startedAt,
            forAgents: true,
            id: connected.keys?.subscriptions?.[0]?.id ?? "",
            position: 0,
            email: "person@example.test",
          },
        ]);
        assert.deepEqual(again, { outcome: CHATGPT_DEVICE_LOGIN.CONNECTED, keys: connected.keys });
        assert.deepEqual(countedProviders(owner), [{ provider: PROVIDER_KEY_PROVIDER.OPENAI }]);
        const [plan] = yield* listProviderKeyRows(owner, PROVIDER_KEY_KIND.CHATGPT_OAUTH);
        assert.equal(
          plan?.accountEmail,
          ID_CLAIMS.email,
          "the plan is named by its account's email",
        );

        // The calls Codex makes, in Codex's own bodies.
        const bodyOf = (url: string) =>
          Effect.promise(() =>
            new Response(checks.find((check) => check.url === url)?.init.body).text(),
          );

        assert.deepEqual(JSON.parse(yield* bodyOf(CODEX_DEVICE_OAUTH.USER_CODE_URL)), {
          client_id: CODEX_DEVICE_OAUTH.CLIENT_ID,
        });
        assert.deepEqual(JSON.parse(yield* bodyOf(CODEX_DEVICE_OAUTH.CODE_POLL_URL)), {
          device_auth_id: DEVICE.AUTH_ID,
          user_code: DEVICE.USER_CODE,
        });
        assert.deepEqual(
          [...new URLSearchParams(yield* bodyOf(CODEX_DEVICE_OAUTH.TOKEN_URL))],
          [
            ["grant_type", "authorization_code"],
            ["client_id", CODEX_DEVICE_OAUTH.CLIENT_ID],
            ["code", DEVICE.AUTHORIZATION_CODE],
            ["redirect_uri", "https://auth.openai.com/deviceauth/callback"],
            ["code_verifier", DEVICE.CODE_VERIFIER],
          ],
        );
        assert.equal(
          checks.filter((check) => check.url === CODEX_DEVICE_OAUTH.TOKEN_URL).length,
          1,
          "the authorization code is exchanged once",
        );

        const stored = JSON.stringify([
          ...(yield* db
            .select()
            .from(accountProviderKey)
            .where(eq(accountProviderKey.userId, owner))),
          ...(yield* db
            .select()
            .from(accountChatGptDeviceLogin)
            .where(eq(accountChatGptDeviceLogin.userId, owner))),
        ]);

        for (const secret of DEVICE_SECRETS) {
          for (const answered of [startedAnswer, connectedAnswer]) {
            assert.ok(!answered.text.includes(secret));
          }

          assert.ok(!stored.includes(secret));
          assert.ok(logged.every((line) => !line.includes(secret)));
        }
      }),
  );

  it.effect(
    "a device-code login whose code lapsed answers expired, and one OpenAI refuses answers refused, each as its fixed sentence",
    () =>
      Effect.gen(function* () {
        const device = fakeDeviceAuth();
        const { owner, other, ask } = yield* openAccounts({ ring: KEK.ONE, auth: device.auth });

        const lapsing = startOf(yield* ask(startDevice(owner)));
        yield* TestClock.adjust("16 minutes");
        const expired = pollOf(yield* ask(pollDevice(owner, lapsing.loginId)));

        const refusing = startOf(yield* ask(startDevice(other)));
        device.state.codePollStatus = HTTP_STATUS.BAD_REQUEST;
        const refused = pollOf(yield* ask(pollDevice(other, refusing.loginId)));
        // A refused login stays refused, though OpenAI would now answer the code.
        device.state.codePollStatus = HTTP_STATUS.OK;
        const stillRefused = pollOf(yield* ask(pollDevice(other, refusing.loginId)));

        assert.deepEqual(expired, {
          outcome: CHATGPT_DEVICE_LOGIN.EXPIRED,
          message: "The code expired before it was entered. Start again for a new one.",
        });
        assert.deepEqual(refused, {
          outcome: CHATGPT_DEVICE_LOGIN.REFUSED,
          message: "Codex did not connect this account. Start again to try once more.",
        });
        assert.deepEqual(stillRefused, refused);

        for (const userId of [owner, other]) {
          assert.equal(keysOf(yield* ask(request(userId))).subscriptions, undefined);
        }
      }),
  );

  it.effect(
    "one account can neither poll nor cancel another's device-code login, and a canceled login answers canceled",
    () =>
      Effect.gen(function* () {
        const device = fakeDeviceAuth();

        const { owner, other, ask, checks } = yield* openAccounts({
          ring: KEK.ONE,
          auth: device.auth,
        });

        const { loginId } = startOf(yield* ask(startDevice(owner)));
        device.state.codePollStatus = HTTP_STATUS.OK;

        const othersPoll = pollOf(yield* ask(pollDevice(other, loginId)));
        const othersCancel = pollOf(yield* ask(cancelDevice(other, loginId)));
        assert.equal(othersPoll.outcome, CHATGPT_DEVICE_LOGIN.CANCELED);
        assert.equal(othersCancel.outcome, CHATGPT_DEVICE_LOGIN.CANCELED);
        assert.ok(
          checks.every((check) => check.url !== CODEX_DEVICE_OAUTH.CODE_POLL_URL),
          "another account's poll asks OpenAI nothing",
        );
        assert.equal(keysOf(yield* ask(request(other))).subscriptions, undefined);

        // The owner's login stood through both, and its own cancel drops it.
        device.state.codePollStatus = HTTP_STATUS.FORBIDDEN;
        assert.equal(
          pollOf(yield* ask(pollDevice(owner, loginId))).outcome,
          CHATGPT_DEVICE_LOGIN.PENDING,
        );
        assert.equal(
          pollOf(yield* ask(cancelDevice(owner, loginId))).outcome,
          CHATGPT_DEVICE_LOGIN.CANCELED,
        );
        assert.deepEqual(pollOf(yield* ask(pollDevice(owner, loginId))), {
          outcome: CHATGPT_DEVICE_LOGIN.CANCELED,
          message: "This connection was canceled. Start again for a new code.",
        });
      }),
  );
});
