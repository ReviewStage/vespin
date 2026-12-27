import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, type KeyObject, randomUUID, sign } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  openProviderKey,
  parseKeyRing,
  sealProviderKey,
} from "@repo/database/models/provider-key-seal";
import { setPlanUsage } from "@repo/database/models/provider-key-store";
import { accountProviderKey } from "@repo/database/schemas/account-provider-key";
import { member, organization, user } from "@repo/database/schemas/auth";
import { getTestDB, joinWorkspace, openWorkspace, WORKSPACE_ROLE } from "@repo/database/testing";
import {
  CHATGPT_DEVICE_LOGIN,
  type ChatGptDevicePollAnswer,
  type ChatGptDeviceStartAnswer,
  CLAUDE_LOGIN,
  chatGptDevicePollAnswerSchema,
  chatGptDeviceStartAnswerSchema,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_QUERY,
  PROVIDER_KEY_REJECTION,
  PROVIDER_KEY_SCOPE,
  PROVIDER_KEY_STATUS,
  type ProviderKeyProvider,
  type ProviderKeysAnswer,
  providerKeysAnswerSchema,
} from "@repo/features/provider-key-wire";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import {
  HTTP_STATUS,
  jsonResponse,
  type RecordedRequest,
  recordingHttpClient,
} from "@repo/wire/testing";
import { and, eq } from "drizzle-orm";
import {
  Cause,
  Clock,
  DateTime,
  Duration,
  Effect,
  Fiber,
  Layer,
  Logger,
  Option,
  Redacted,
  Result,
  Schema,
} from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { recordingProductAnalytics, SERVER_EVENT } from "../events/server-events.js";
import { AfterResponse } from "../http/after-response.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { CODEX_DEVICE_OAUTH } from "./chatgpt-credentials.js";
import { CHATGPT_USAGE_URL } from "./chatgpt-usage.js";
import { CLAUDE_OAUTH } from "./claude-login.js";
import { providerKeysProcedures } from "./provider-keys-procedures.js";

const ORIGIN = "https://app.test";
const KEYS_PATH = "/api/account/provider-keys";

const KEK = {
  ONE: `1:${Buffer.alloc(32, 1).toString("base64")}`,
  OTHER: `1:${Buffer.alloc(32, 7).toString("base64")}`,
} as const;

const KEY = {
  ANTHROPIC: "sk-ant-api03-test-key-0000000000000000wxyz",
  OPENAI: "sk-proj-test-key-00000000000000000000abcd",
  CURSOR: "grok_test-key-0000000000000000000000000mnop",
  CURSOR_LEGACY: "crsr_test-key-0000000000000000000000000mnop",
} as const;

const AUTH_ORIGIN = "https://auth.openai.com";
const REVOCATION_URL = `${AUTH_ORIGIN}/oauth/revoke`;
const DISCOVERY_URL = `${AUTH_ORIGIN}/.well-known/openid-configuration`;
const JWKS_URL = `${AUTH_ORIGIN}/.well-known/jwks.json`;

function signingKey(kid: string) {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const { kty = "", n = "", e = "" } = publicKey.export({ format: "jwk" });

  return { kid, privateKey, jwk: { kty, n, e, kid, alg: "RS256" } };
}

const OPENAI_KEY = signingKey("openai-key-1");

function signedJwt(
  claims: Record<string, WireBoundaryInput>,
  key: { kid: string; privateKey: KeyObject },
) {
  const part = (value: WireBoundaryInput) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");

  const signed = `${part({ alg: "RS256", kid: key.kid, typ: "JWT" })}.${part(claims)}`;

  return `${signed}.${sign("RSA-SHA256", Buffer.from(signed), key.privateKey).toString("base64url")}`;
}

const openAiAuth =
  () =>
  (request: RecordedRequest): Response => {
    if (request.url === DISCOVERY_URL) {
      return jsonResponse({ revocation_endpoint: REVOCATION_URL, jwks_uri: JWKS_URL });
    }

    if (request.url === JWKS_URL) return jsonResponse({ keys: [OPENAI_KEY.jwk] });

    return new Response(null, { status: HTTP_STATUS.OK });
  };

const ANTHROPIC_MODELS_URL = "https://api.anthropic.com/v1/models";

const CLAUDE_USAGE_URL = "https://api.anthropic.com/v1/messages";

const CURSOR_MODELS_URL = "https://api.cursor.com/v1/models";

const OPENAI_MODELS_URL = "https://api.openai.com/v1/models";

const GEMINI_MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models";

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
  readonly text: string;
}

type ProviderAnswers = ReadonlyMap<string, number>;

const ACCEPTING: ProviderAnswers = new Map([
  [KEY.ANTHROPIC, HTTP_STATUS.OK],
  [KEY.OPENAI, HTTP_STATUS.OK],
  [KEY.CURSOR, HTTP_STATUS.OK],
]);

function keyOf(headers: Headers): string {
  return (
    headers.get("x-api-key") ??
    headers.get("x-goog-api-key") ??
    headers.get("authorization")?.replace(/^Bearer /u, "") ??
    ""
  );
}

type ClaudeUsageAnswers = ReadonlyMap<string, Response>;

const openAccounts = (
  options: {
    ring?: string;
    provider?: ProviderAnswers;
    claudeUsage?: ClaudeUsageAnswers;
    cursor?: Response;
    auth?: (request: RecordedRequest) => Response;
    usage?: (request: RecordedRequest) => Response;
    claudeLogin?: () => Response;
  } = {},
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

    for (const id of [owner, other]) {
      yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
    }

    const ownerWorkspace = yield* openWorkspace(owner);
    yield* openWorkspace(other);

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
          : request.url === CLAUDE_USAGE_URL
            ? (options.claudeUsage?.get(keyOf(request.headers))?.clone() ?? jsonResponse({}))
            : request.url === CLAUDE_OAUTH.TOKEN_URL && options.claudeLogin !== undefined
              ? options.claudeLogin()
              : request.url === CURSOR_MODELS_URL && options.cursor !== undefined
                ? options.cursor.clone()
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

    return { owner, other, ownerWorkspace, bearers, ask, checks: provider.requests, logged };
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
      ...noHostedEnvironment,
      providerKeyEncryptionKeys: seams.ring === undefined ? undefined : Redacted.make(seams.ring),
    };

    const recorder = Logger.make(({ message, cause }) => {
      seams.logged.push(`${JSON.stringify(message)} ${Cause.pretty(cause)}`);
    });

    const kept: Fiber.Fiber<void>[] = [];

    const services = Layer.mergeAll(
      Layer.succeed(AfterResponse, {
        keep: (work) =>
          Effect.map(Effect.forkDetach(work), (fiber) => {
            kept.push(fiber);
          }),
      }),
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
    yield* Effect.forEach(kept, Fiber.join, { discard: true });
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
  } = {},
) {
  const url = new URL(init.path ?? KEYS_PATH, ORIGIN);

  if (init.query !== undefined) url.search = init.query;

  return new Request(url, {
    method: init.method ?? "GET",
    headers: {
      ...(userId === undefined ? undefined : { authorization: `Bearer ${userId}` }),
      ...(init.body === undefined ? undefined : { "content-type": "application/json" }),
    },
    ...(init.body === undefined ? undefined : { body: JSON.stringify(init.body) }),
  });
}

const save = (userId: string, provider: ProviderKeyProvider, key: string) =>
  request(userId, { method: "PUT", body: { provider, key } });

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

const SETUP_TOKEN = "sk-ant-oat01-test-setup-token-000000000000000000000000tokn";

const saveToken = (userId: string, provider: ProviderKeyProvider, key: string) =>
  request(userId, {
    method: "PUT",
    body: { provider, key, kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN },
  });

const ID_CLAIMS = {
  iss: AUTH_ORIGIN,
  aud: CODEX_DEVICE_OAUTH.CLIENT_ID,
  sub: "chatgpt-subject-0000",
  email: "person@example.test",
  exp: 4_000_000_000,
} as const;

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

const DEVICE = {
  AUTH_ID: "deviceauth-test-0000000000000000000000did",
  USER_CODE: "ABCD-1234",
  AUTHORIZATION_CODE: "test-authorization-code-0000000000000acd",
  CODE_VERIFIER: "test-code-verifier-000000000000000000000ver",
  REFRESH_TOKEN: "test-codex-refresh-token-00000000000000ref",
  WORKSPACE: "chatgpt-workspace-0000",
} as const;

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

type State = { codePollStatus: number };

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

function startOf(answered: Answer): ChatGptDeviceStartAnswer {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
  const read = readEither(chatGptDeviceStartAnswerSchema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's: ${read.failure.refusal}`);

  return read.success;
}

function pollOf(answered: Answer): ChatGptDevicePollAnswer {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
  const read = readEither(chatGptDevicePollAnswerSchema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's: ${read.failure.refusal}`);

  return read.success;
}

const connectPlan = <E, R>(
  ask: (request: Request) => Effect.Effect<Answer, E, R>,
  userId: string,
) =>
  Effect.gen(function* () {
    const { loginId } = startOf(yield* ask(startDevice(userId)));

    return pollOf(yield* ask(pollDevice(userId, loginId)));
  });

function keysOf(answered: Answer): ProviderKeysAnswer {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
  const read = readEither(providerKeysAnswerSchema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's: ${read.failure.refusal}`);

  return read.success;
}

const CLAUDE_LOGIN_PATH = {
  START: "/api/account/claude/login",
  FINISH: "/api/account/claude/login/finish",
} as const;

const CLAUDE_CODE = "test-claude-authorization-code-0000000000cod";

const claudeAnswers = (...answers: readonly (() => Response)[]) => {
  const left = [...answers];

  return () => (left.length > 1 ? left.shift() : left[0])?.() ?? jsonResponse({});
};

const claudeConnects = () =>
  jsonResponse({ access_token: SETUP_TOKEN, token_type: "Bearer", expires_in: 31_536_000 });

const claudeRefuses = () => jsonResponse({ error: "invalid_grant" }, HTTP_STATUS.BAD_REQUEST);

const startClaude = (userId: string, body?: WireBoundaryInput) =>
  request(userId, {
    method: "POST",
    path: CLAUDE_LOGIN_PATH.START,
    ...(body === undefined ? undefined : { body }),
  });

const finishClaude = (userId: string, challengeToken: string, code: string) =>
  request(userId, {
    method: "POST",
    path: CLAUDE_LOGIN_PATH.FINISH,
    body: { challengeToken, code },
  });

function claudeStartOf(answered: Answer) {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);

  const { authorizeUrl, challengeToken } = Schema.decodeUnknownSync(
    Schema.Struct({ authorizeUrl: Schema.String, challengeToken: Schema.String }),
  )(answered.body);

  const address = new URL(authorizeUrl);

  return { address, challengeToken, state: address.searchParams.get("state") ?? "" };
}

const claudeOutcomeOf = (answered: Answer) => {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);

  return Schema.decodeUnknownSync(Schema.Struct({ outcome: Schema.String }))(answered.body).outcome;
};

const refusal = (status: number, error: string) => ({ status, body: { error } });

const ANALYTICS = recordingProductAnalytics();

const countedProviders = (userId: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === userId && event.name === SERVER_EVENT.PROVIDER_KEY_CREATE)
    .map((event) => event.properties);

const countedRejections = (userId: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === userId && event.name === SERVER_EVENT.PROVIDER_KEY_REJECT)
    .map((event) => event.properties);

it.layer(getTestDB())("the provider keys route", (it) => {
  it.effect(
    "a key is kept and answered as its hint, unverified, at the instant it was saved, and never as itself; its provider is asked for its model list alone",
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
              status: PROVIDER_KEY_STATUS.UNVERIFIED,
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
          checks.map((check) => [check.url, keyOf(check.headers)]),
          [[ANTHROPIC_MODELS_URL, KEY.ANTHROPIC]],
        );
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
    "a key its provider refuses is rejected as invalid, counted, never logged, and nothing is kept, while a bare 403 from Anthropic leaves the key unverified",
    () =>
      Effect.gen(function* () {
        const googleKey = `${"AIza"}${"0".repeat(31)}rfsd`;

        const refusing: ProviderAnswers = new Map([
          [KEY.ANTHROPIC, HTTP_STATUS.FORBIDDEN],
          [KEY.OPENAI, HTTP_STATUS.FORBIDDEN],
          [KEY.CURSOR, HTTP_STATUS.UNAUTHORIZED],
          [googleKey, HTTP_STATUS.FORBIDDEN],
        ]);

        const { owner, ask, checks, logged } = yield* openAccounts({
          ring: KEK.ONE,
          provider: refusing,
        });

        const unnamed = keysOf(
          yield* ask(save(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, KEY.ANTHROPIC)),
        );

        assert.equal(unnamed.rejected, undefined);
        assert.deepEqual(
          unnamed.keys.map((kept) => kept.status),
          [PROVIDER_KEY_STATUS.UNVERIFIED],
        );

        const refusedSaves = [
          [PROVIDER_KEY_PROVIDER.OPENAI, KEY.OPENAI],
          [PROVIDER_KEY_PROVIDER.CURSOR, KEY.CURSOR],
          [PROVIDER_KEY_PROVIDER.GOOGLE, googleKey],
        ] as const;

        for (const [provider, key] of refusedSaves) {
          const answered = keysOf(yield* ask(save(owner, provider, key)));

          assert.deepEqual(
            answered,
            { ...unnamed, rejected: PROVIDER_KEY_REJECTION.INVALID },
            provider,
          );
          assert.deepEqual(countedRejections(owner).at(-1), {
            provider,
            kind: PROVIDER_KEY_KIND.API_KEY,
            rejection: PROVIDER_KEY_REJECTION.INVALID,
          });
          assert.ok(logged.every((line) => !line.includes(key)));
        }

        assert.deepEqual(
          checks.map((check) => check.url),
          [ANTHROPIC_MODELS_URL, OPENAI_MODELS_URL, CURSOR_MODELS_URL, GEMINI_MODELS_URL],
          "each provider is asked once about its own key",
        );
      }),
  );

  it.effect.each([
    { status: HTTP_STATUS.UNAUTHORIZED, rejected: PROVIDER_KEY_REJECTION.INVALID, stands: [] },
    { status: 529, rejected: undefined, stands: [PROVIDER_KEY_STATUS.UNVERIFIED] },
  ])(
    "an Anthropic key answered $status is rejected as $rejected and stands as $stands",
    ({ status, rejected, stands }) =>
      Effect.gen(function* () {
        const { owner, ask } = yield* openAccounts({
          ring: KEK.ONE,
          provider: new Map([[KEY.ANTHROPIC, status]]),
        });

        const saved = keysOf(
          yield* ask(save(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, KEY.ANTHROPIC)),
        );

        assert.equal(saved.rejected, rejected);
        assert.deepEqual(
          saved.keys.map((kept) => kept.status),
          stands,
        );
      }),
  );

  it.effect("a refused replacement leaves the saved key as it stood", () =>
    Effect.gen(function* () {
      const replacement = "sk-proj-refused-key-00000000000000000refd";
      const { owner, ask } = yield* openAccounts({ ring: KEK.ONE });
      const saved = keysOf(yield* ask(save(owner, PROVIDER_KEY_PROVIDER.OPENAI, KEY.OPENAI)));

      const answered = keysOf(
        yield* ask(
          request(owner, {
            method: "PUT",
            body: {
              provider: PROVIDER_KEY_PROVIDER.OPENAI,
              key: replacement,
              subscriptionId: saved.keys[0]?.id ?? "",
            },
          }),
        ),
      );

      assert.deepEqual(answered, { ...saved, rejected: PROVIDER_KEY_REJECTION.INVALID });
    }),
  );

  it.effect(
    "a Cursor key on the free plan is kept, and the save itself answers it ineligible",
    () =>
      Effect.gen(function* () {
        const { owner, ask, logged } = yield* openAccounts({
          ring: KEK.ONE,
          cursor: jsonResponse(
            { error: { code: "plan_required", message: "Please upgrade to Pro." } },
            HTTP_STATUS.FORBIDDEN,
          ),
        });

        const saved = keysOf(yield* ask(save(owner, PROVIDER_KEY_PROVIDER.CURSOR, KEY.CURSOR)));
        assert.equal(saved.rejected, undefined);

        assert.deepEqual(
          saved.keys.map((kept) => kept.status),
          [PROVIDER_KEY_STATUS.INELIGIBLE],
        );
        assert.ok(logged.every((line) => !line.includes(KEY.CURSOR)));
      }),
  );

  it.effect(
    "a key spelled as another provider's keeps nothing, says why, is never sent anywhere, and is not logged",
    () =>
      Effect.gen(function* () {
        const { owner, ask, checks, logged } = yield* openAccounts({ ring: KEK.ONE });

        const misplaced = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.OPENAI, KEY.ANTHROPIC));
        const reversed = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, KEY.OPENAI));
        const toCursor = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.CURSOR, KEY.OPENAI));
        const fromCursor = yield* ask(save(owner, PROVIDER_KEY_PROVIDER.OPENAI, KEY.CURSOR));

        const fromLegacyCursor = yield* ask(
          save(owner, PROVIDER_KEY_PROVIDER.OPENAI, KEY.CURSOR_LEGACY),
        );

        const answers = [misplaced, reversed, toCursor, fromCursor, fromLegacyCursor];

        for (const answered of answers) {
          assert.deepEqual(keysOf(answered), {
            keys: [],
            rejected: PROVIDER_KEY_REJECTION.WRONG_PROVIDER,
          });
        }

        assert.deepEqual(checks, [], "a misplaced key is sent to no provider");

        for (const key of [KEY.ANTHROPIC, KEY.OPENAI, KEY.CURSOR, KEY.CURSOR_LEGACY]) {
          assert.ok(
            logged.every((line) => !line.includes(key)),
            "no line logs a key",
          );

          for (const answered of answers) {
            assert.ok(!answered.text.includes(key));
          }
        }
      }),
  );

  const TRIED_KEY = "sk-ant-api03-tried-0000000000000000000000trid";
  const NOT_A_SETUP_TOKEN = "sk-ant-api03-not-a-setup-token-00000000000000tokn";

  it.effect.each([
    {
      path: "wrong_provider",
      key: KEY.ANTHROPIC,
      saves: (owner: string) => [save(owner, PROVIDER_KEY_PROVIDER.OPENAI, KEY.ANTHROPIC)],
      counted: { provider: "openai", kind: "api_key", rejection: "wrong_provider" },
    },
    {
      path: "too_many_tries",
      key: TRIED_KEY,
      saves: (owner: string) =>
        Array.from({ length: 11 }, () => save(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, TRIED_KEY)),
      counted: { provider: "anthropic", kind: "api_key", rejection: "too_many_tries" },
    },
    {
      path: "a subscription refusal",
      key: NOT_A_SETUP_TOKEN,
      saves: (owner: string) => [
        saveToken(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, NOT_A_SETUP_TOKEN),
      ],
      counted: { provider: "anthropic", kind: "claude_setup_token", rejection: "invalid" },
    },
  ])(
    "a key rejected as $path is logged and counted by its provider, kind, rejection and upstream status alone",
    ({ key, saves, counted }) =>
      Effect.gen(function* () {
        const { owner, ask, logged } = yield* openAccounts({ ring: KEK.ONE });

        let answered = keysOf(yield* ask(request(owner)));

        for (const each of saves(owner)) answered = keysOf(yield* ask(each));

        assert.equal(answered.rejected, counted.rejection);
        assert.deepEqual(countedRejections(owner).at(-1), counted);
        assert.ok(
          logged.some((line) =>
            line.startsWith(JSON.stringify(["a provider key was rejected", counted])),
          ),
        );
        assert.ok(logged.every((line) => !line.includes(key)));
        assert.ok(!JSON.stringify(countedRejections(owner)).includes(key));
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
    "a deployment without a ring, or with one it cannot read, is unavailable, and no log carries the ring or the key",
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
    "a gateway's token is kept unchecked beside its base URL, which a save without one leaves alone and an explicit null clears",
    () =>
      Effect.gen(function* () {
        const { owner, ask, checks, logged } = yield* openAccounts({ ring: KEK.ONE });
        const askedUrls = () => checks.map((check) => check.url);
        const gateway = "https://gateway.example.test/v1";
        const token = "your-api-key-1";

        const put = (body: Record<string, WireBoundaryInput>) =>
          ask(
            request(owner, {
              method: "PUT",
              body: { provider: PROVIDER_KEY_PROVIDER.ANTHROPIC, ...body },
            }),
          );

        const withSecret = yield* put({
          key: token,
          baseUrl: "https://me:pw@gateway.example.test",
        });

        assert.equal(withSecret.status, HOSTED_HTTP_STATUS.BAD_REQUEST);

        const added = keysOf(
          yield* put({ key: token, baseUrl: "https://Gateway.Example.test/v1/" }),
        );

        const [kept] = added.keys;
        const subscriptionId = kept?.id ?? "";

        assert.equal(added.keys.length, 1);
        assert.equal(kept?.baseUrl, gateway);
        assert.equal(kept?.status, PROVIDER_KEY_STATUS.UNVERIFIED);
        assert.deepEqual(
          checks,
          [],
          "neither the gateway nor the provider is asked about the token",
        );

        const prefixed = "sk-gateway-tok2";
        const resavedAnswer = yield* put({ key: prefixed, subscriptionId });
        const resaved = keysOf(resavedAnswer);

        assert.equal(resaved.keys[0]?.hint, "…tok2");
        assert.ok(!resavedAnswer.text.includes(prefixed), "the hint never spells out the token");

        assert.deepEqual(
          resaved.keys.map((key) => [key.id, key.baseUrl, key.status]),
          [[subscriptionId, gateway, PROVIDER_KEY_STATUS.UNVERIFIED]],
        );
        assert.deepEqual(checks, []);

        const cleared = keysOf(yield* put({ key: KEY.ANTHROPIC, subscriptionId, baseUrl: null }));

        assert.deepEqual(
          cleared.keys.map((key) => [key.id, key.baseUrl, key.status]),
          [[subscriptionId, undefined, PROVIDER_KEY_STATUS.UNVERIFIED]],
        );
        assert.deepEqual(
          askedUrls(),
          [ANTHROPIC_MODELS_URL],
          "a key without a gateway is checked with the provider",
        );
        assert.ok(logged.every((line) => !line.includes(token) && !line.includes(gateway)));
      }),
  );

  it.effect(
    "a Claude setup-token is kept sealed and unverified as a subscription beside the keys, its usage read as it is saved, the token sent to Anthropic alone and never answered or logged, and removed by its kind for the bearer's account alone",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        yield* TestClock.adjust("1 hour");
        const savedAt = yield* Clock.currentTimeMillis;
        const resetsAt = savedAt + Duration.toMillis(Duration.hours(5));

        const { owner, other, ask, checks, logged } = yield* openAccounts({
          ring: KEK.ONE,
          claudeUsage: new Map([
            [
              SETUP_TOKEN,
              new Response("{}", {
                headers: {
                  "anthropic-ratelimit-unified-5h-utilization": "0.25",
                  "anthropic-ratelimit-unified-5h-reset": String(resetsAt / 1000),
                },
              }),
            ],
          ]),
        });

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

        const usage = { usedPercent: 25, windowMins: 300, resetsAt };

        const subscription = {
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
          hint: "sk-ant-…tokn",
          addedAt: savedAt,
          status: PROVIDER_KEY_STATUS.VERIFIED,
          statusAt: savedAt,
          forAgents: true,
          id: keysOf(saved).subscriptions?.[0]?.id ?? "",
          position: 0,
          usage,
          usageWindows: [usage],
          usageHeardAt: savedAt,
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
        assert.deepEqual(
          checks.map((check) => check.url),
          [CLAUDE_USAGE_URL],
          "the save reads the plan's usage once",
        );
        assert.ok(!saved.text.includes(SETUP_TOKEN));
        assert.ok(!stored.includes(SETUP_TOKEN));
        assert.ok(!stored.includes(Buffer.from(SETUP_TOKEN).toString("base64")));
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

  it.effect.each([PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN, PROVIDER_KEY_KIND.CHATGPT_OAUTH])(
    "a %s plan's limit stands to its named reset when Settings opens, and a refresh the member asks for lifts it where the plan answers with room",
    (kind) =>
      Effect.gen(function* () {
        const db = yield* Database;
        const device = fakeDeviceAuth();
        device.state.codePollStatus = HTTP_STATUS.OK;
        yield* TestClock.adjust("1 hour");
        const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.days(3));

        const { owner, ask } = yield* openAccounts({
          ring: KEK.ONE,
          auth: device.auth,
          provider: new Map([[SETUP_TOKEN, HTTP_STATUS.OK]]),
          usage: () =>
            jsonResponse({
              rate_limit: {
                primary_window: {
                  used_percent: 99,
                  limit_window_seconds: 604_800,
                  reset_at: resetsAt / 1000,
                },
              },
            }),
        });

        if (kind === PROVIDER_KEY_KIND.CHATGPT_OAUTH) yield* connectPlan(ask, owner);
        else yield* ask(saveToken(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, SETUP_TOKEN));

        yield* db
          .update(accountProviderKey)
          .set({
            status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
            statusAt: new Date(yield* Clock.currentTimeMillis),
            limitResetsAt: new Date(resetsAt),
          })
          .where(eq(accountProviderKey.userId, owner));
        yield* TestClock.adjust("10 minutes");

        const opened = keysOf(yield* ask(request(owner))).subscriptions?.[0];

        const refreshed = keysOf(
          yield* ask(
            request(owner, {
              method: "POST",
              path: "/api/account/provider-keys/usage",
              body: { subscriptionId: opened?.id ?? "" },
            }),
          ),
        ).subscriptions?.[0];

        expect([
          [opened?.status, opened?.limitResetsAt],
          [refreshed?.status, refreshed?.limitResetsAt],
        ]).toEqual([
          [PROVIDER_KEY_STATUS.LIMIT_REACHED, resetsAt],
          [PROVIDER_KEY_STATUS.VERIFIED, undefined],
        ]);
      }),
  );

  it.effect.each([
    {
      path: "refused by OpenAI's poll",
      pollStatus: HTTP_STATUS.BAD_REQUEST,
      waited: "0 millis",
      counted: {
        provider: "openai",
        kind: "chatgpt_oauth",
        rejection: "refused",
        upstream_status: HTTP_STATUS.BAD_REQUEST,
      },
    },
    {
      path: "expired",
      pollStatus: HTTP_STATUS.FORBIDDEN,
      waited: "16 minutes",
      counted: { provider: "openai", kind: "chatgpt_oauth", rejection: "expired" },
    },
  ] as const)(
    "a device-code login $path is logged and counted once, by its provider, kind, rejection and upstream status alone",
    ({ pollStatus, waited, counted }) =>
      Effect.gen(function* () {
        const device = fakeDeviceAuth();
        const { owner, ask, logged } = yield* openAccounts({ ring: KEK.ONE, auth: device.auth });
        const { loginId } = startOf(yield* ask(startDevice(owner)));
        device.state.codePollStatus = pollStatus;
        yield* TestClock.adjust(waited);

        const polls = [
          pollOf(yield* ask(pollDevice(owner, loginId))),
          pollOf(yield* ask(pollDevice(owner, loginId))),
        ];

        assert.deepEqual(
          polls.map((poll) => poll.outcome),
          [counted.rejection, counted.rejection],
        );
        assert.deepEqual(countedRejections(owner), [counted]);
        assert.equal(
          logged.filter((line) =>
            line.startsWith(JSON.stringify(["a provider key was rejected", counted])),
          ).length,
          1,
        );

        for (const secret of [loginId, DEVICE.AUTH_ID, DEVICE.USER_CODE]) {
          assert.ok(logged.every((line) => !line.includes(secret)));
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

  it.effect(
    "lists other workspaces with connected providers without secrets, copies and re-seals into target workspace idempotently, and enforces isolation",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const { owner, other, ask } = yield* openAccounts({ ring: KEK.ONE });

        const sourceWorkspaceId = `ws-src-${randomUUID()}`;
        const targetWorkspaceId = `ws-dst-${randomUUID()}`;
        const otherOnlyWorkspaceId = `ws-other-${randomUUID()}`;
        const now = yield* DateTime.nowAsDate;

        yield* db.insert(organization).values([
          {
            id: sourceWorkspaceId,
            name: "Personal Studio",
            slug: sourceWorkspaceId,
            createdAt: now,
          },
          { id: targetWorkspaceId, name: "Acme Team", slug: targetWorkspaceId, createdAt: now },
          {
            id: otherOnlyWorkspaceId,
            name: "Other Org",
            slug: otherOnlyWorkspaceId,
            createdAt: now,
          },
        ]);

        yield* db.insert(member).values([
          {
            id: randomUUID(),
            organizationId: sourceWorkspaceId,
            userId: owner,
            role: "owner",
            createdAt: now,
          },
          {
            id: randomUUID(),
            organizationId: sourceWorkspaceId,
            userId: other,
            role: "member",
            createdAt: now,
          },
          {
            id: randomUUID(),
            organizationId: targetWorkspaceId,
            userId: owner,
            role: "owner",
            createdAt: now,
          },
          {
            id: randomUUID(),
            organizationId: otherOnlyWorkspaceId,
            userId: other,
            role: "owner",
            createdAt: now,
          },
        ]);

        yield* ask(
          request(owner, {
            method: "PUT",
            body: {
              workspaceId: sourceWorkspaceId,
              provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
              kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
              key: SETUP_TOKEN,
            },
          }),
        );

        yield* ask(
          request(owner, {
            method: "PUT",
            body: {
              workspaceId: sourceWorkspaceId,
              provider: PROVIDER_KEY_PROVIDER.OPENAI,
              key: KEY.OPENAI,
            },
          }),
        );

        yield* ask(
          request(other, {
            method: "PUT",
            body: {
              workspaceId: sourceWorkspaceId,
              provider: PROVIDER_KEY_PROVIDER.CURSOR,
              key: KEY.CURSOR,
            },
          }),
        );

        yield* ask(
          request(other, {
            method: "PUT",
            body: {
              workspaceId: otherOnlyWorkspaceId,
              provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
              key: KEY.ANTHROPIC,
            },
          }),
        );

        const resetsAt = now.getTime() + Duration.toMillis(Duration.hours(1));
        const usageWindows = [{ usedPercent: 85, resetsAt }];
        yield* db
          .update(accountProviderKey)
          .set({
            status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
            limitResetsAt: new Date(resetsAt),
            stopAtPercent: 80,
            usageWindows,
            usageHeardAt: now,
            offeredModels: ["offered-model"],
          })
          .where(
            and(
              eq(accountProviderKey.userId, owner),
              eq(accountProviderKey.organizationId, sourceWorkspaceId),
              eq(accountProviderKey.kind, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
            ),
          );

        const copyRequest = {
          sourceWorkspaceId,
          workspaceId: targetWorkspaceId,
          providers: Object.values(PROVIDER_KEY_PROVIDER),
        };

        const targetBefore = yield* ask(
          request(owner, { query: `workspaceId=${targetWorkspaceId}` }),
        );

        expect(targetBefore.status).toBe(HTTP_STATUS.OK);
        expect(targetBefore.text).not.toContain(SETUP_TOKEN);
        expect(targetBefore.text).not.toContain(KEY.OPENAI);
        expect(targetBefore.text).not.toContain(KEY.CURSOR);

        const beforeKeys = keysOf(targetBefore);
        expect(beforeKeys.keys).toEqual([]);
        expect(beforeKeys.availableConnections?.map((row) => row.provider)).toEqual([
          PROVIDER_KEY_PROVIDER.ANTHROPIC,
          PROVIDER_KEY_PROVIDER.OPENAI,
        ]);
        expect(beforeKeys.subscriptions).toBeUndefined();
        expect(beforeKeys.otherWorkspaces).toEqual([
          {
            workspaceId: sourceWorkspaceId,
            workspaceName: "Personal Studio",
            providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_PROVIDER.OPENAI],
          },
        ]);

        const copied = yield* ask(
          request(owner, {
            method: "POST",
            path: "/api/account/provider-keys/copy",
            body: copyRequest,
          }),
        );

        expect(copied.status).toBe(HTTP_STATUS.OK);
        const copiedKeys = keysOf(copied);
        expect(copiedKeys.keys).toHaveLength(1);
        expect(copiedKeys.keys[0]?.provider).toBe(PROVIDER_KEY_PROVIDER.OPENAI);
        expect(copiedKeys.subscriptions).toHaveLength(1);
        expect(copiedKeys.subscriptions?.[0]?.provider).toBe(PROVIDER_KEY_PROVIDER.ANTHROPIC);
        expect(copiedKeys.subscriptions?.[0]?.kind).toBe(PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN);

        expect(copiedKeys.subscriptions?.[0]).toMatchObject({
          status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
          limitResetsAt: resetsAt,
          usageWindows,
          usageHeardAt: now.getTime(),
          stopAtPercent: 80,
        });

        const copiedAgain = yield* ask(
          request(owner, {
            method: "POST",
            path: "/api/account/provider-keys/copy",
            body: copyRequest,
          }),
        );

        expect(copiedAgain.status).toBe(HTTP_STATUS.OK);
        const copiedAgainKeys = keysOf(copiedAgain);
        expect(copiedAgainKeys.connectedFromSource).toEqual([
          PROVIDER_KEY_PROVIDER.ANTHROPIC,
          PROVIDER_KEY_PROVIDER.OPENAI,
        ]);
        expect(copiedAgainKeys.keys).toHaveLength(1);
        expect(copiedAgainKeys.subscriptions).toHaveLength(1);

        const sourceDbRows = yield* db
          .select()
          .from(accountProviderKey)
          .where(
            and(
              eq(accountProviderKey.userId, owner),
              eq(accountProviderKey.organizationId, sourceWorkspaceId),
            ),
          );

        const targetDbRows = yield* db
          .select()
          .from(accountProviderKey)
          .where(
            and(
              eq(accountProviderKey.userId, owner),
              eq(accountProviderKey.organizationId, targetWorkspaceId),
            ),
          );

        expect(targetDbRows).toHaveLength(2);
        const parsedRing = parseKeyRing(Redacted.make(KEK.ONE));
        expect(Result.isSuccess(parsedRing)).toBe(true);

        if (Result.isSuccess(parsedRing)) {
          const ring = parsedRing.success;

          for (const targetRow of targetDbRows) {
            const matchingSource = sourceDbRows.find(
              (row) => row.provider === targetRow.provider && row.kind === targetRow.kind,
            );

            expect(matchingSource).toBeDefined();
            expect(targetRow.offeredModels).toEqual(matchingSource?.offeredModels);
            expect(targetRow.sealedKey).not.toBe(matchingSource?.sealedKey);
            expect(targetRow.sealedDataKey).not.toBe(matchingSource?.sealedDataKey);

            const opened = openProviderKey(
              ring,
              { userId: owner, provider: targetRow.provider, kind: targetRow.kind },
              targetRow,
            );

            expect(Result.isSuccess(opened)).toBe(true);

            if (Result.isSuccess(opened)) {
              const expected =
                targetRow.kind === PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN ? SETUP_TOKEN : KEY.OPENAI;

              expect(Redacted.value(opened.success)).toBe(expected);
            }
          }
        }

        const subscriptionId = copiedKeys.subscriptions?.[0]?.id;
        expect.assert(subscriptionId);
        yield* TestClock.adjust("1 second");
        const asked = yield* DateTime.nowAsDate;
        const newerUsage = [{ usedPercent: 97, resetsAt }];
        const heard = new Date(now.getTime() + 1);
        yield* db
          .update(accountProviderKey)
          .set({
            status: PROVIDER_KEY_STATUS.INVALID,
            usageWindows: newerUsage,
            usageHeardAt: heard,
            stopAtPercent: 75,
          })
          .where(
            and(
              eq(accountProviderKey.organizationId, targetWorkspaceId),
              eq(accountProviderKey.userId, owner),
              eq(accountProviderKey.kind, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
            ),
          );

        yield* TestClock.adjust("1 second");

        const repaired = keysOf(
          yield* ask(
            request(owner, {
              method: "POST",
              path: "/api/account/provider-keys/copy",
              body: copyRequest,
            }),
          ),
        );

        expect(repaired.subscriptions?.[0]).toMatchObject({
          usageWindows: newerUsage,
          usageHeardAt: heard.getTime(),
          stopAtPercent: 75,
        });

        const refreshed = { usedPercent: 99, resetsAt };
        yield* setPlanUsage({
          userId: owner,
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
          window: refreshed,
          subscriptionId,
          savedBy: asked,
          heardAt: asked,
        });

        const afterRefresh = keysOf(
          yield* ask(request(owner, { query: `workspaceId=${targetWorkspaceId}` })),
        );

        expect(afterRefresh.subscriptions?.[0]?.usageWindows).toEqual([refreshed]);

        const otherCopyFromOtherOnly = yield* ask(
          request(owner, {
            method: "POST",
            path: "/api/account/provider-keys/copy",
            body: {
              sourceWorkspaceId: otherOnlyWorkspaceId,
              workspaceId: targetWorkspaceId,
              providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC],
            },
          }),
        );

        expect(otherCopyFromOtherOnly.status).toBe(HTTP_STATUS.BAD_REQUEST);

        const copyIntoNonMemberTarget = yield* ask(
          request(owner, {
            method: "POST",
            path: "/api/account/provider-keys/copy",
            body: {
              sourceWorkspaceId,
              workspaceId: otherOnlyWorkspaceId,
              providers: [PROVIDER_KEY_PROVIDER.CURSOR],
            },
          }),
        );

        expect(copyIntoNonMemberTarget.status).toBe(HTTP_STATUS.BAD_REQUEST);

        const otherCopyOwnOnly = yield* ask(
          request(other, {
            method: "POST",
            path: "/api/account/provider-keys/copy",
            body: {
              sourceWorkspaceId,
              workspaceId: otherOnlyWorkspaceId,
              providers: [PROVIDER_KEY_PROVIDER.CURSOR],
            },
          }),
        );

        expect(otherCopyOwnOnly.status).toBe(HTTP_STATUS.OK);
        const otherCopiedKeys = keysOf(otherCopyOwnOnly);
        expect(otherCopiedKeys.keys.map((key) => key.provider)).toEqual([
          PROVIDER_KEY_PROVIDER.ANTHROPIC,
          PROVIDER_KEY_PROVIDER.CURSOR,
        ]);
        expect(otherCopiedKeys.subscriptions).toBeUndefined();
      }),
  );

  it.effect(
    "bulk copy skips a manually connected provider but individual Add keeps its other plan",
    () =>
      Effect.gen(function* () {
        const { owner, ask } = yield* openAccounts({ ring: KEK.ONE });
        const sourceWorkspaceId = yield* openWorkspace(owner);
        const workspaceId = yield* openWorkspace(owner);
        const { ANTHROPIC, OPENAI, CURSOR } = PROVIDER_KEY_PROVIDER;

        const savePlan = (id: string, key: string) =>
          ask(
            request(owner, {
              method: "PUT",
              body: {
                workspaceId: id,
                provider: ANTHROPIC,
                kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
                key,
                add: true,
              },
            }),
          );

        yield* savePlan(sourceWorkspaceId, SETUP_TOKEN);
        yield* ask(
          request(owner, {
            method: "PUT",
            body: { workspaceId: sourceWorkspaceId, provider: OPENAI, key: KEY.OPENAI },
          }),
        );
        const saved = keysOf(yield* savePlan(workspaceId, SETUP_TOKEN.replace("tokn", "mine")));
        expect(saved.subscriptions).toHaveLength(1);
        const offered = saved.availableConnections?.find((item) => item.provider === ANTHROPIC);
        expect(offered?.sources).toMatchObject([{ workspaceId: sourceWorkspaceId }]);
        expect(saved.otherWorkspaces).toMatchObject([
          { workspaceId: sourceWorkspaceId, providers: [OPENAI] },
        ]);

        yield* ask(
          request(owner, {
            method: "PUT",
            body: { workspaceId: sourceWorkspaceId, provider: CURSOR, key: KEY.CURSOR },
          }),
        );

        const copied = keysOf(
          yield* ask(
            request(owner, {
              method: "POST",
              path: "/api/account/provider-keys/copy",
              body: { sourceWorkspaceId, workspaceId, providers: [ANTHROPIC, OPENAI] },
            }),
          ),
        );

        expect(copied.subscriptions).toEqual(saved.subscriptions);
        expect(copied.keys.map((key) => key.provider)).toEqual([OPENAI]);
        expect(copied.otherWorkspaces).toMatchObject([
          { workspaceId: sourceWorkspaceId, providers: [CURSOR] },
        ]);

        const added = keysOf(
          yield* ask(
            request(owner, {
              method: "POST",
              path: "/api/account/provider-keys/copy",
              body: {
                sourceWorkspaceId,
                workspaceId,
                providers: [ANTHROPIC],
                sourceCredentialId: offered?.id,
              },
            }),
          ),
        );

        expect(added.subscriptions).toHaveLength(2);
        expect(added.availableConnections?.map((item) => item.provider)).toEqual([CURSOR]);
      }),
  );

  it.effect("one offer per exact credential across workspaces and one copy per selected row", () =>
    Effect.gen(function* () {
      const distinct = KEY.OPENAI.replace("0000", "1111");

      const { owner, ask } = yield* openAccounts({
        ring: KEK.ONE,
        provider: new Map([...ACCEPTING, [distinct, HTTP_STATUS.OK]]),
      });

      const db = yield* Database;
      const stage = yield* openWorkspace(owner);
      const atlas = yield* openWorkspace(owner);
      const workspaceId = yield* openWorkspace(owner);
      const provider = PROVIDER_KEY_PROVIDER.OPENAI;

      const save = (id: string, key: string, baseUrl?: string) =>
        ask(
          request(owner, {
            method: "PUT",
            body: {
              workspaceId: id,
              provider,
              key,
              ...(baseUrl === undefined ? undefined : { baseUrl }),
            },
          }),
        );

      yield* save(stage, KEY.OPENAI);
      yield* save(atlas, KEY.OPENAI);
      yield* save(stage, distinct);
      const endpoint = "https://api.example.com/v1";
      yield* save(atlas, KEY.OPENAI, endpoint);
      yield* db
        .update(accountProviderKey)
        .set({ label: "Builds" })
        .where(eq(accountProviderKey.userId, owner));
      const before = yield* ask(request(owner, { query: `workspaceId=${workspaceId}` }));
      expect(before.text).not.toContain(KEY.OPENAI);
      const offered = keysOf(before).availableConnections ?? [];
      expect(offered).toHaveLength(3);
      const shared = offered.find((item) => item.sources.length === 2);

      if (shared === undefined) return assert.fail("Expected one credential in both workspaces");
      expect(shared.sources.map((ws) => ws.workspaceId).toSorted()).toEqual(
        [stage, atlas].toSorted(),
      );
      expect(shared.label).toBe("Builds");
      expect(offered.filter((item) => item.hint === shared.hint)).toHaveLength(2);
      expect(offered.find((item) => item.baseUrl === endpoint)?.sources).toMatchObject([
        { workspaceId: atlas },
      ]);

      const copy = (sourceWorkspaceId: string) =>
        ask(
          request(owner, {
            method: "POST",
            path: "/api/account/provider-keys/copy",
            body: {
              sourceWorkspaceId,
              workspaceId,
              providers: [provider],
              sourceCredentialId: shared.id,
            },
          }),
        );

      const mismatch = keysOf(yield* copy(shared.sources[0].workspaceId === stage ? atlas : stage));
      expect(mismatch.keys).toEqual([]);
      expect(mismatch.connectedFromSource).toEqual([]);

      for (const attempt of [
        copy(shared.sources[0].workspaceId),
        copy(shared.sources[0].workspaceId),
      ]) {
        const added = keysOf(yield* attempt);
        expect(added.keys).toMatchObject([{ provider, label: "Builds", hint: shared.hint }]);
        expect(added.availableConnections?.map((row) => row.id)).toEqual(
          offered.filter((item) => item.id !== shared.id).map((row) => row.id),
        );
      }
    }),
  );

  it.effect(
    "Add all reconnects an invalid matching key in place and leaves a connected match alone",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const { owner, ask } = yield* openAccounts({ ring: KEK.ONE });
        const sourceWorkspaceId = yield* openWorkspace(owner);
        const workspaceId = yield* openWorkspace(owner);

        for (const id of [workspaceId, sourceWorkspaceId]) {
          yield* ask(
            request(owner, {
              method: "PUT",
              body: { workspaceId: id, provider: PROVIDER_KEY_PROVIDER.OPENAI, key: KEY.OPENAI },
            }),
          );
        }

        const [invalid] = yield* db
          .update(accountProviderKey)
          .set({ status: PROVIDER_KEY_STATUS.INVALID, label: "Team key" })
          .where(
            and(
              eq(accountProviderKey.userId, owner),
              eq(accountProviderKey.organizationId, workspaceId),
            ),
          )
          .returning({ id: accountProviderKey.id });

        const copy = () =>
          ask(
            request(owner, {
              method: "POST",
              path: "/api/account/provider-keys/copy",
              body: { sourceWorkspaceId, workspaceId, providers: [PROVIDER_KEY_PROVIDER.OPENAI] },
            }),
          );

        const recovered = keysOf(yield* copy());
        expect(recovered.keys).toMatchObject([
          {
            id: invalid?.id,
            label: "Team key",
            status: PROVIDER_KEY_STATUS.UNVERIFIED,
          },
        ]);
        expect(recovered.otherWorkspaces).toBeUndefined();
        yield* TestClock.adjust("1 minute");
        expect(keysOf(yield* copy()).keys).toEqual(recovered.keys);

        yield* db
          .update(accountProviderKey)
          .set({ status: PROVIDER_KEY_STATUS.INVALID })
          .where(
            and(
              eq(accountProviderKey.organizationId, sourceWorkspaceId),
              eq(accountProviderKey.userId, owner),
            ),
          );
        const stale = keysOf(yield* copy());
        expect(stale.keys).toEqual(recovered.keys);
        expect(stale.connectedFromSource).toEqual([]);
      }),
  );

  it.effect(
    "concurrent copies keep distinct keys with the same hint and skip rotating, invalid and unreadable credentials",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;

        const { owner, ask } = yield* openAccounts({
          ring: KEK.ONE,
          provider: ACCEPTING,
        });

        const parsedRing = parseKeyRing(Redacted.make(KEK.ONE));
        expect(Result.isSuccess(parsedRing)).toBe(true);

        if (Result.isFailure(parsedRing)) return;
        const ring = parsedRing.success;

        const sourceWorkspaceId = `ws-src-${randomUUID()}`;
        const targetWorkspaceId = `ws-dst-${randomUUID()}`;
        const now = yield* DateTime.nowAsDate;

        yield* db.insert(organization).values([
          {
            id: sourceWorkspaceId,
            name: "Source Filter",
            slug: sourceWorkspaceId,
            createdAt: now,
          },
          {
            id: targetWorkspaceId,
            name: "Target Concurrent",
            slug: targetWorkspaceId,
            createdAt: now,
          },
        ]);

        yield* db.insert(member).values([
          {
            id: randomUUID(),
            organizationId: sourceWorkspaceId,
            userId: owner,
            role: "owner",
            createdAt: now,
          },
          {
            id: randomUUID(),
            organizationId: targetWorkspaceId,
            userId: owner,
            role: "owner",
            createdAt: now,
          },
        ]);

        const sealedChatGpt = sealProviderKey(
          ring,
          {
            userId: owner,
            provider: PROVIDER_KEY_PROVIDER.OPENAI,
            kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
          },
          Redacted.make(JSON.stringify({ refreshToken: "rt-live", accessToken: "at-live" })),
        );

        const sealedInvalid = sealProviderKey(
          ring,
          {
            userId: owner,
            provider: PROVIDER_KEY_PROVIDER.CURSOR,
            kind: PROVIDER_KEY_KIND.API_KEY,
          },
          Redacted.make(KEY.CURSOR),
        );

        const sealedValid = sealProviderKey(
          ring,
          {
            userId: owner,
            provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
            kind: PROVIDER_KEY_KIND.API_KEY,
          },
          Redacted.make(KEY.ANTHROPIC),
        );

        const sameHint = sealProviderKey(
          ring,
          {
            userId: owner,
            provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
            kind: PROVIDER_KEY_KIND.API_KEY,
          },
          Redacted.make(randomUUID()),
        );

        yield* db.insert(accountProviderKey).values([
          {
            organizationId: sourceWorkspaceId,
            userId: owner,
            provider: PROVIDER_KEY_PROVIDER.OPENAI,
            kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
            keyVersion: sealedChatGpt.keyVersion,
            sealedDataKey: sealedChatGpt.sealedDataKey,
            sealedKey: sealedChatGpt.sealedKey,
            hint: "ChatGPT",
            status: PROVIDER_KEY_STATUS.VERIFIED,
            statusAt: now,
            position: 0,
            createdAt: now,
          },
          {
            organizationId: sourceWorkspaceId,
            userId: owner,
            provider: PROVIDER_KEY_PROVIDER.CURSOR,
            kind: PROVIDER_KEY_KIND.API_KEY,
            keyVersion: sealedInvalid.keyVersion,
            sealedDataKey: sealedInvalid.sealedDataKey,
            sealedKey: sealedInvalid.sealedKey,
            hint: "key_…bad",
            status: PROVIDER_KEY_STATUS.INVALID,
            statusAt: now,
            position: 0,
            createdAt: now,
          },
          {
            organizationId: sourceWorkspaceId,
            userId: owner,
            provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
            kind: PROVIDER_KEY_KIND.API_KEY,
            keyVersion: sealedValid.keyVersion,
            sealedDataKey: sealedValid.sealedDataKey,
            sealedKey: sealedValid.sealedKey,
            hint: "sk-ant-…1234",
            status: PROVIDER_KEY_STATUS.VERIFIED,
            statusAt: now,
            position: 0,
            createdAt: now,
          },
          {
            organizationId: sourceWorkspaceId,
            userId: owner,
            provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
            kind: PROVIDER_KEY_KIND.API_KEY,
            ...sameHint,
            hint: "sk-ant-…1234",
            status: PROVIDER_KEY_STATUS.VERIFIED,
            statusAt: now,
            position: 1,
            createdAt: now,
          },
          {
            organizationId: sourceWorkspaceId,
            userId: owner,
            provider: PROVIDER_KEY_PROVIDER.CURSOR,
            kind: PROVIDER_KEY_KIND.API_KEY,
            ...sealedInvalid,
            keyVersion: sealedInvalid.keyVersion + 1,
            hint: "unavailable",
            status: PROVIDER_KEY_STATUS.VERIFIED,
            statusAt: now,
            position: 1,
            createdAt: now,
          },
        ]);

        const before = keysOf(
          yield* ask(request(owner, { query: `workspaceId=${targetWorkspaceId}` })),
        );

        expect(before.otherWorkspaces).toEqual([
          {
            workspaceId: sourceWorkspaceId,
            workspaceName: "Source Filter",
            providers: [PROVIDER_KEY_PROVIDER.ANTHROPIC],
          },
        ]);

        const copyCall = () =>
          ask(
            request(owner, {
              method: "POST",
              path: "/api/account/provider-keys/copy",
              body: {
                sourceWorkspaceId,
                workspaceId: targetWorkspaceId,
                providers: Object.values(PROVIDER_KEY_PROVIDER),
              },
            }),
          );

        const [first, second] = yield* Effect.all([copyCall(), copyCall()], {
          concurrency: "unbounded",
        });

        expect(first.status).toBe(HTTP_STATUS.OK);
        expect(second.status).toBe(HTTP_STATUS.OK);

        const targetDbRows = yield* db
          .select()
          .from(accountProviderKey)
          .where(
            and(
              eq(accountProviderKey.userId, owner),
              eq(accountProviderKey.organizationId, targetWorkspaceId),
            ),
          );

        expect(targetDbRows).toHaveLength(2);
        expect(targetDbRows.map((row) => row.position).toSorted()).toEqual([0, 1]);

        for (const row of targetDbRows) {
          expect(row.provider).toBe(PROVIDER_KEY_PROVIDER.ANTHROPIC);
          expect(row.kind).toBe(PROVIDER_KEY_KIND.API_KEY);
        }
      }),
  );

  it.effect(
    "workspace API keys are managed by workspace owners and admins alone, read-only for members without secrets, and isolated from non-members",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;

        const { owner, other, ownerWorkspace, bearers, ask, logged } = yield* openAccounts({
          ring: KEK.ONE,
        });

        const teammate = `user-${randomUUID()}`;
        yield* db
          .insert(user)
          .values({ id: teammate, name: "Member", email: `${teammate}@app.test` });
        yield* joinWorkspace(ownerWorkspace, teammate, WORKSPACE_ROLE.MEMBER);
        bearers.set(`Bearer ${teammate}`, teammate);

        const wsQuery = `${PROVIDER_KEY_QUERY.WORKSPACE_ID}=${encodeURIComponent(ownerWorkspace)}`;

        const memberSave = yield* ask(
          request(teammate, {
            method: "PUT",
            body: {
              workspaceId: ownerWorkspace,
              provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
              key: KEY.ANTHROPIC,
              scope: PROVIDER_KEY_SCOPE.WORKSPACE,
            },
          }),
        );

        assert.equal(memberSave.status, HOSTED_HTTP_STATUS.FORBIDDEN);

        const outsiderSave = yield* ask(
          request(other, {
            method: "PUT",
            body: {
              workspaceId: ownerWorkspace,
              provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
              key: KEY.ANTHROPIC,
              scope: PROVIDER_KEY_SCOPE.WORKSPACE,
            },
          }),
        );

        assert.equal(outsiderSave.status, HOSTED_HTTP_STATUS.BAD_REQUEST);

        const saved = yield* ask(
          request(owner, {
            method: "PUT",
            body: {
              workspaceId: ownerWorkspace,
              provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
              key: KEY.ANTHROPIC,
              baseUrl: "https://gateway.team.test/v1",
              scope: PROVIDER_KEY_SCOPE.WORKSPACE,
            },
          }),
        );

        assert.equal(saved.status, HTTP_STATUS.OK);
        const savedBody = keysOf(saved);
        assert.equal(savedBody.keys.length, 0);
        assert.equal(savedBody.workspaceKeys?.length, 1);
        assert.equal(savedBody.workspaceKeys?.[0]?.provider, PROVIDER_KEY_PROVIDER.ANTHROPIC);
        assert.equal(savedBody.workspaceKeys?.[0]?.baseUrl, "https://gateway.team.test/v1");
        assert.ok(!saved.text.includes(KEY.ANTHROPIC));

        const memberRead = yield* ask(request(teammate, { query: wsQuery }));
        assert.equal(memberRead.status, HTTP_STATUS.OK);
        assert.equal(keysOf(memberRead).workspaceKeys?.length, 1);
        assert.ok(!memberRead.text.includes(KEY.ANTHROPIC));

        const outsiderRead = yield* ask(request(other, { query: wsQuery }));
        assert.equal(outsiderRead.status, HOSTED_HTTP_STATUS.BAD_REQUEST);

        const renamed = keysOf(
          yield* ask(
            request(teammate, {
              method: "PUT",
              path: "/api/account/provider-keys/label",
              body: {
                workspaceId: ownerWorkspace,
                provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
                kind: PROVIDER_KEY_KIND.API_KEY,
                subscriptionId: savedBody.workspaceKeys?.[0]?.id ?? "",
                label: "Mine now",
              },
            }),
          ),
        );

        assert.equal(renamed.workspaceKeys?.length, 1);
        assert.equal(renamed.workspaceKeys?.[0]?.label, undefined);

        const memberDelete = yield* ask(
          request(teammate, {
            method: "DELETE",
            query: `${wsQuery}&${PROVIDER_KEY_QUERY.PROVIDER}=${PROVIDER_KEY_PROVIDER.ANTHROPIC}&${PROVIDER_KEY_QUERY.SCOPE}=${PROVIDER_KEY_SCOPE.WORKSPACE}`,
          }),
        );

        assert.equal(memberDelete.status, HOSTED_HTTP_STATUS.FORBIDDEN);

        const ownerDelete = yield* ask(
          request(owner, {
            method: "DELETE",
            query: `${wsQuery}&${PROVIDER_KEY_QUERY.PROVIDER}=${PROVIDER_KEY_PROVIDER.ANTHROPIC}&${PROVIDER_KEY_QUERY.SCOPE}=${PROVIDER_KEY_SCOPE.WORKSPACE}`,
          }),
        );

        assert.equal(ownerDelete.status, HTTP_STATUS.OK);
        assert.equal(keysOf(ownerDelete).workspaceKeys, undefined);
        assert.ok(logged.every((line) => !line.includes(KEY.ANTHROPIC)));
      }),
  );

  it.effect("a Claude sign-in trades the pasted code for a token and seals it", () =>
    Effect.gen(function* () {
      const { owner, ownerWorkspace, ask, checks, logged } = yield* openAccounts({
        ring: KEK.ONE,
        claudeLogin: claudeConnects,
      });

      const started = yield* ask(startClaude(owner));
      const { address, challengeToken, state } = claudeStartOf(started);
      const { code_challenge: codeChallenge, ...asked } = Object.fromEntries(address.searchParams);

      expect(`${address.origin}${address.pathname}`).toBe(CLAUDE_OAUTH.AUTHORIZE_URL);
      expect(asked).toEqual({
        code: "true",
        client_id: CLAUDE_OAUTH.CLIENT_ID,
        response_type: "code",
        redirect_uri: CLAUDE_OAUTH.REDIRECT_URI,
        scope: "user:inference",
        code_challenge_method: "S256",
        state,
      });

      const finished = yield* ask(
        finishClaude(owner, challengeToken, ` ${CLAUDE_CODE}#\n${state} `),
      );

      assert.equal(claudeOutcomeOf(finished), CLAUDE_LOGIN.CONNECTED);

      const exchange = checks.find((sent) => sent.url === CLAUDE_OAUTH.TOKEN_URL);
      const sent = yield* Effect.promise(() => new Response(exchange?.init.body).json());
      const verifier = String(sent.code_verifier);
      expect(sent).toEqual({
        grant_type: "authorization_code",
        code: CLAUDE_CODE,
        redirect_uri: CLAUDE_OAUTH.REDIRECT_URI,
        client_id: CLAUDE_OAUTH.CLIENT_ID,
        code_verifier: verifier,
        state,
        expires_in: 31_536_000,
      });
      expect(createHash("sha256").update(verifier).digest("base64url")).toBe(codeChallenge);

      const db = yield* Database;

      const [row] = yield* db
        .select()
        .from(accountProviderKey)
        .where(eq(accountProviderKey.userId, owner));

      assert(row !== undefined);
      expect(row.organizationId).toBe(ownerWorkspace);
      expect(row.kind).toBe(PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN);
      const ring = Result.getOrThrow(parseKeyRing(Redacted.make(KEK.ONE)));

      const opened = openProviderKey(
        ring,
        {
          userId: owner,
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
        },
        row,
      );

      expect(Redacted.value(Result.getOrThrow(opened))).toBe(SETUP_TOKEN);
      expect(countedProviders(owner)).toEqual([{ provider: PROVIDER_KEY_PROVIDER.ANTHROPIC }]);

      const told = [started.text, finished.text, ...logged].join("\n");
      expect(Buffer.from(challengeToken).toString()).not.toContain(verifier);

      for (const secret of [verifier, SETUP_TOKEN, CLAUDE_CODE]) expect(told).not.toContain(secret);
    }),
  );

  it.effect("a Claude sign-in adds a plan, and one naming a plan replaces that one", () =>
    Effect.gen(function* () {
      const { owner, ask } = yield* openAccounts({ ring: KEK.ONE, claudeLogin: claudeConnects });
      yield* ask(saveToken(owner, PROVIDER_KEY_PROVIDER.ANTHROPIC, SETUP_TOKEN));

      const signIn = (landing: WireBoundaryInput) =>
        Effect.gen(function* () {
          const { challengeToken, state } = claudeStartOf(yield* ask(startClaude(owner, landing)));
          yield* ask(finishClaude(owner, challengeToken, `${CLAUDE_CODE}#${state}`));

          return (keysOf(yield* ask(request(owner))).subscriptions ?? []).map((plan) => plan.id);
        });

      const added = yield* signIn({ add: true });
      assert.equal(added.length, 2);
      expect(yield* signIn({ subscriptionId: added[1] ?? "" })).toEqual(added);
    }),
  );

  it.effect("another member, a changed challenge, and a lapsed one finish no Claude sign-in", () =>
    Effect.gen(function* () {
      const { owner, other, ask, checks } = yield* openAccounts({
        ring: KEK.ONE,
        claudeLogin: claudeConnects,
      });

      const { challengeToken, state } = claudeStartOf(yield* ask(startClaude(owner)));
      const code = `${CLAUDE_CODE}#${state}`;
      const changed = challengeToken.replace(/.(?="\}$)/u, (last) => (last === "A" ? "B" : "A"));

      const outcomes = [
        claudeOutcomeOf(yield* ask(finishClaude(other, challengeToken, code))),
        claudeOutcomeOf(yield* ask(finishClaude(owner, "not-a-challenge", code))),
        claudeOutcomeOf(yield* ask(finishClaude(owner, `${challengeToken} x`, code))),
        claudeOutcomeOf(yield* ask(finishClaude(owner, changed, code))),
      ];

      yield* TestClock.adjust(Duration.minutes(31));
      outcomes.push(claudeOutcomeOf(yield* ask(finishClaude(owner, challengeToken, code))));

      expect(outcomes).toEqual(outcomes.map(() => CLAUDE_LOGIN.EXPIRED));
      expect(checks.filter((sent) => sent.url === CLAUDE_OAUTH.TOKEN_URL)).toEqual([]);
      expect(keysOf(yield* ask(request(other))).subscriptions).toBeUndefined();
    }),
  );

  it.effect("a member who left the workspace finishes no Claude sign-in into it", () =>
    Effect.gen(function* () {
      const { other, ownerWorkspace, ask, checks } = yield* openAccounts({
        ring: KEK.ONE,
        claudeLogin: claudeConnects,
      });

      yield* joinWorkspace(ownerWorkspace, other, WORKSPACE_ROLE.MEMBER);

      const { challengeToken, state } = claudeStartOf(
        yield* ask(startClaude(other, { workspaceId: ownerWorkspace })),
      );

      const db = yield* Database;
      yield* db
        .delete(member)
        .where(and(eq(member.organizationId, ownerWorkspace), eq(member.userId, other)));

      const finished = yield* ask(finishClaude(other, challengeToken, `${CLAUDE_CODE}#${state}`));

      assert.equal(finished.status, HOSTED_HTTP_STATUS.BAD_REQUEST);
      expect(checks.filter((sent) => sent.url === CLAUDE_OAUTH.TOKEN_URL)).toEqual([]);
    }),
  );

  it.effect("a code of another sign-in, or one without its state, is refused unsent", () =>
    Effect.gen(function* () {
      const { owner, ask, checks } = yield* openAccounts({
        ring: KEK.ONE,
        claudeLogin: claudeConnects,
      });

      const { challengeToken, state } = claudeStartOf(yield* ask(startClaude(owner)));
      const another = claudeStartOf(yield* ask(startClaude(owner)));

      for (const code of [
        CLAUDE_CODE,
        `#${state}`,
        `${CLAUDE_CODE}#${another.state}`,
        `${CLAUDE_CODE}#${state}#`,
      ]) {
        const finished = yield* ask(finishClaude(owner, challengeToken, code));
        assert.equal(claudeOutcomeOf(finished), CLAUDE_LOGIN.REFUSED);
      }

      expect(checks.filter((sent) => sent.url === CLAUDE_OAUTH.TOKEN_URL)).toEqual([]);
    }),
  );

  it.effect.each([
    { named: "a refused code", answers: claudeRefuses, outcome: CLAUDE_LOGIN.REFUSED },
    {
      named: "a server error",
      answers: () => jsonResponse({}, HTTP_STATUS.SERVER_ERROR),
      outcome: CLAUDE_LOGIN.UNREACHABLE,
    },
    {
      named: "a page in place of an answer",
      answers: () => new Response("<html>", { status: HTTP_STATUS.FORBIDDEN }),
      outcome: CLAUDE_LOGIN.UNREACHABLE,
    },
    {
      named: "an answer with another token",
      answers: () => jsonResponse({ access_token: "another-kind-of-token" }),
      outcome: CLAUDE_LOGIN.UNREACHABLE,
    },
  ])("$named saves nothing, and the same sign-in can finish after", ({ answers, outcome }) =>
    Effect.gen(function* () {
      const { owner, ask, logged } = yield* openAccounts({
        ring: KEK.ONE,
        claudeLogin: claudeAnswers(answers, claudeConnects),
      });

      const { challengeToken, state } = claudeStartOf(yield* ask(startClaude(owner)));
      const finish = finishClaude(owner, challengeToken, `${CLAUDE_CODE}#${state}`);

      assert.equal(claudeOutcomeOf(yield* ask(finish.clone())), outcome);
      expect(keysOf(yield* ask(request(owner))).subscriptions).toBeUndefined();
      assert.equal(claudeOutcomeOf(yield* ask(finish)), CLAUDE_LOGIN.CONNECTED);

      const told = logged.join("\n");

      for (const secret of [CLAUDE_CODE, state, "another-kind-of-token"]) {
        expect(told).not.toContain(secret);
      }
    }),
  );
});
