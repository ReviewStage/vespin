import {
  FAST_ACCESS,
  type FastAccess,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyProvider,
  type ProviderKeyStatus,
  pastedKeyHint,
} from "@repo/features/provider-key-wire";
import { Duration, Effect, Predicate, Redacted, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import { HOSTED_OPENAI_DEFAULTS } from "./openai.js";

const ANTHROPIC_CHECK = {
  URL: "https://api.anthropic.com/v1/messages",
  VERSION: "2023-06-01",
  BETA: "fast-mode-2026-02-01",
  BODY: {
    model: "claude-opus-5-5",
    max_tokens: 1,
    speed: "fast",
    output_config: { effort: "low" },
    messages: [{ role: "user", content: "Hi" }],
  },
} as const;

const FAST_LIMIT_ZERO = /rate limit of 0 fast mode/iu;

const CREDIT_SPENT = /credit balance is too low/iu;

const KEY_CHECK_TIMEOUT = Duration.seconds(8);

const REFUSED_STATUS: ReadonlyMap<string, ProviderKeyStatus> = new Map([
  ["authentication_error", PROVIDER_KEY_STATUS.INVALID],
  ["permission_error", PROVIDER_KEY_STATUS.INVALID],
  ["billing_error", PROVIDER_KEY_STATUS.QUOTA_EXCEEDED],
]);

const AnthropicRefusalSchema = Schema.Struct({
  error: Schema.Struct({ type: Schema.String, message: Schema.String }),
});

const OPENAI_MODELS_URL = `${HOSTED_OPENAI_DEFAULTS.BASE_URL}/models`;

const GEMINI_MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models";

const XAI_MODELS_URL = "https://api.x.ai/v1/models";

const XAI_KEY_INCORRECT = /incorrect api key/iu;

const GEMINI_KEY_HEADER = "x-goog-api-key";

const GEMINI_KEY_INVALID = "API_KEY_INVALID";

const OPENAI_SCOPE_MISSING = /missing scopes/iu;

const modelListErrorSchema = Schema.Struct({
  message: Schema.optionalKey(Schema.String),
  details: Schema.optionalKey(
    Schema.Array(Schema.Struct({ reason: Schema.optionalKey(Schema.String) })),
  ),
});

type ModelListError = typeof modelListErrorSchema.Type;

const ModelListRefusalSchema = Schema.Struct({
  error: Schema.Union([modelListErrorSchema, Schema.String]),
});

export interface ProviderKeyChecked {
  readonly fastAccess?: FastAccess;
  readonly refused?: ProviderKeyStatus;
}

const ANTHROPIC_KEY_PREFIX = "sk-ant-";
const OPENAI_KEY_PREFIX = "sk-";
const CURSOR_KEY_PREFIX = "grok_";
const CURSOR_LEGACY_KEY_PREFIX = "crsr_";
const GOOGLE_KEY_PREFIX = "AIza";
const XAI_KEY_PREFIX = "xai-";

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const KEY_REFUSED_STATUSES: ReadonlySet<number> = new Set([401, 403]);

export function spelledForOther(
  provider: ProviderKeyProvider,
  key: Redacted.Redacted<string>,
): boolean {
  const revealed = Redacted.value(key);
  const anthropic = revealed.startsWith(ANTHROPIC_KEY_PREFIX);
  const openai = !anthropic && revealed.startsWith(OPENAI_KEY_PREFIX);

  const cursor =
    revealed.startsWith(CURSOR_KEY_PREFIX) || revealed.startsWith(CURSOR_LEGACY_KEY_PREFIX);

  const google = revealed.startsWith(GOOGLE_KEY_PREFIX);
  const xai = revealed.startsWith(XAI_KEY_PREFIX);

  switch (provider) {
    case PROVIDER_KEY_PROVIDER.ANTHROPIC:
      return openai || cursor || google || xai;
    case PROVIDER_KEY_PROVIDER.OPENAI:
      return anthropic || cursor || google || xai;
    case PROVIDER_KEY_PROVIDER.CURSOR:
      return anthropic || openai || google || xai;
    case PROVIDER_KEY_PROVIDER.GOOGLE:
      return anthropic || openai || cursor || xai;
    case PROVIDER_KEY_PROVIDER.XAI:
      return anthropic || openai || cursor || google;
  }
}

export function providerKeyHint(key: Redacted.Redacted<string>): string {
  return pastedKeyHint(Redacted.value(key));
}

function refusalRead({ error }: typeof AnthropicRefusalSchema.Type): ProviderKeyChecked {
  if (FAST_LIMIT_ZERO.test(error.message)) return { fastAccess: FAST_ACCESS.NOT_ENABLED };

  const refused = CREDIT_SPENT.test(error.message)
    ? PROVIDER_KEY_STATUS.QUOTA_EXCEEDED
    : REFUSED_STATUS.get(error.type);

  return refused === undefined ? {} : { refused };
}

const checkAnthropicKey = /* @__PURE__ */ Effect.fnUntraced(function* (
  key: Redacted.Redacted<string>,
): Effect.fn.Return<ProviderKeyChecked, never, HttpClient.HttpClient> {
  const client = yield* HttpClient.HttpClient;

  const request = HttpClientRequest.post(ANTHROPIC_CHECK.URL).pipe(
    HttpClientRequest.setHeaders({
      "x-api-key": Redacted.value(key),
      "anthropic-version": ANTHROPIC_CHECK.VERSION,
      "anthropic-beta": ANTHROPIC_CHECK.BETA,
    }),
    HttpClientRequest.bodyJsonUnsafe(ANTHROPIC_CHECK.BODY),
  );

  return yield* client.execute(request).pipe(
    Effect.flatMap((response) =>
      response.status === HTTP_OK
        ? Effect.succeed<ProviderKeyChecked>({ fastAccess: FAST_ACCESS.ENABLED })
        : Effect.map(
            HttpClientResponse.schemaBodyJson(AnthropicRefusalSchema)(response),
            refusalRead,
          ),
    ),
    Effect.scoped,
    Effect.timeout(KEY_CHECK_TIMEOUT),
    Effect.orElseSucceed((): ProviderKeyChecked => ({})),
  );
});

const checkByModelList = /* @__PURE__ */ Effect.fnUntraced(function* (
  request: HttpClientRequest.HttpClientRequest,
  refuses: (status: number, error: ModelListError) => boolean,
): Effect.fn.Return<ProviderKeyChecked, never, HttpClient.HttpClient> {
  const client = yield* HttpClient.HttpClient;

  return yield* client.execute(request).pipe(
    Effect.flatMap((response) =>
      response.status === HTTP_OK
        ? Effect.succeed(false)
        : HttpClientResponse.schemaBodyJson(ModelListRefusalSchema)(response).pipe(
            Effect.map(({ error }) => (Predicate.isString(error) ? { message: error } : error)),
            Effect.orElseSucceed((): ModelListError => ({})),
            Effect.map((error) => refuses(response.status, error)),
          ),
    ),
    Effect.scoped,
    Effect.timeout(KEY_CHECK_TIMEOUT),
    Effect.orElseSucceed(() => false),
    Effect.map(
      (refused): ProviderKeyChecked => (refused ? { refused: PROVIDER_KEY_STATUS.INVALID } : {}),
    ),
  );
});

const checkOpenAiKey = (key: Redacted.Redacted<string>) =>
  checkByModelList(
    HttpClientRequest.get(OPENAI_MODELS_URL).pipe(HttpClientRequest.bearerToken(key)),
    (status, { message = "" }) =>
      KEY_REFUSED_STATUSES.has(status) && !OPENAI_SCOPE_MISSING.test(message),
  );

const checkGeminiKey = (key: Redacted.Redacted<string>) =>
  checkByModelList(
    HttpClientRequest.get(GEMINI_MODELS_URL).pipe(
      HttpClientRequest.setHeader(GEMINI_KEY_HEADER, Redacted.value(key)),
    ),
    (status, { details = [] }) =>
      KEY_REFUSED_STATUSES.has(status) ||
      (status === HTTP_BAD_REQUEST && details.some(({ reason }) => reason === GEMINI_KEY_INVALID)),
  );

const checkXaiKey = (key: Redacted.Redacted<string>) =>
  checkByModelList(
    HttpClientRequest.get(XAI_MODELS_URL).pipe(HttpClientRequest.bearerToken(key)),
    (status, { message = "" }) =>
      KEY_REFUSED_STATUSES.has(status) ||
      (status === HTTP_BAD_REQUEST && XAI_KEY_INCORRECT.test(message)),
  );

export function checkProviderKey(
  provider: ProviderKeyProvider,
  key: Redacted.Redacted<string>,
): Effect.Effect<ProviderKeyChecked, never, HttpClient.HttpClient> {
  switch (provider) {
    case PROVIDER_KEY_PROVIDER.ANTHROPIC:
      return checkAnthropicKey(key);
    case PROVIDER_KEY_PROVIDER.OPENAI:
      return checkOpenAiKey(key);
    case PROVIDER_KEY_PROVIDER.GOOGLE:
      return checkGeminiKey(key);
    case PROVIDER_KEY_PROVIDER.XAI:
      return checkXaiKey(key);
    case PROVIDER_KEY_PROVIDER.CURSOR:
      return Effect.succeed({});
  }
}
