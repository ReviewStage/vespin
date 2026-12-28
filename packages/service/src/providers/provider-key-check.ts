import { CURSOR_PLAN_REQUIRED } from "@repo/agent-runner/protocol";
import {
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyProvider,
  type ProviderKeyStatus,
  pastedKeyHint,
} from "@repo/features/provider-key-wire";
import { Duration, Effect, Redacted, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import { CURSOR_MODELS_URL } from "./cursor-models.js";
import { HOSTED_OPENAI_DEFAULTS } from "./openai.js";

const KEY_CHECK_TIMEOUT = Duration.seconds(8);

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_FORBIDDEN = 403;
const KEY_REFUSED_STATUSES: ReadonlySet<number> = new Set([401, HTTP_FORBIDDEN]);

const OPENAI_SCOPE_MISSING = /missing scopes/iu;
const GEMINI_KEY_INVALID = "API_KEY_INVALID";

const ANTHROPIC_PERMISSION_ERROR = "permission_error";

const RefusalSchema = Schema.Struct({
  error: Schema.Struct({
    type: Schema.optionalKey(Schema.NullOr(Schema.String)),
    code: Schema.optionalKey(Schema.NullOr(Schema.Union([Schema.String, Schema.Number]))),
    message: Schema.optionalKey(Schema.String),
    details: Schema.optionalKey(Schema.Unknown),
  }),
});

const isGeminiDetails = Schema.is(
  Schema.Array(Schema.Struct({ reason: Schema.optionalKey(Schema.String) })),
);

type Refusal = (typeof RefusalSchema.Type)["error"];

export interface ProviderKeyChecked {
  readonly refused?: ProviderKeyStatus;
}

const UNVERIFIED: ProviderKeyChecked = {};
const INVALID: ProviderKeyChecked = { refused: PROVIDER_KEY_STATUS.INVALID };

interface ProviderKeyCheck {
  readonly url: string;
  readonly headers: (key: string) => Readonly<Record<string, string>>;
  readonly refusal?: (status: number, error: Refusal) => ProviderKeyChecked | undefined;
}

const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

const PROVIDER_KEY_CHECKS: Readonly<Record<ProviderKeyProvider, ProviderKeyCheck>> = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    url: "https://api.anthropic.com/v1/models",
    headers: (key) => ({ "x-api-key": key, "anthropic-version": "2023-06-01" }),
    refusal: (status, { type }) =>
      status === HTTP_FORBIDDEN && type !== ANTHROPIC_PERMISSION_ERROR ? UNVERIFIED : undefined,
  },
  [PROVIDER_KEY_PROVIDER.OPENAI]: {
    url: `${HOSTED_OPENAI_DEFAULTS.BASE_URL}/models`,
    headers: bearer,
    refusal: (_status, { message = "" }) =>
      OPENAI_SCOPE_MISSING.test(message) ? UNVERIFIED : undefined,
  },
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    url: "https://generativelanguage.googleapis.com/v1beta/models",
    headers: (key) => ({ "x-goog-api-key": key }),
    refusal: (status, { details }) =>
      status === HTTP_BAD_REQUEST &&
      isGeminiDetails(details) &&
      details.some(({ reason }) => reason === GEMINI_KEY_INVALID)
        ? INVALID
        : undefined,
  },
  [PROVIDER_KEY_PROVIDER.CURSOR]: {
    url: CURSOR_MODELS_URL,
    headers: bearer,
    refusal: (status, { code }) => {
      if (code === CURSOR_PLAN_REQUIRED) return { refused: PROVIDER_KEY_STATUS.INELIGIBLE };

      return status === HTTP_FORBIDDEN ? UNVERIFIED : undefined;
    },
  },
};

const ANTHROPIC_KEY_PREFIX = "sk-ant-";
const OPENAI_KEY_PREFIX = "sk-";
const CURSOR_KEY_PREFIX = "grok_";
const CURSOR_LEGACY_KEY_PREFIX = "crsr_";
const GOOGLE_KEY_PREFIX = "AIza";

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

  switch (provider) {
    case PROVIDER_KEY_PROVIDER.ANTHROPIC:
      return openai || cursor || google;
    case PROVIDER_KEY_PROVIDER.OPENAI:
      return anthropic || cursor || google;
    case PROVIDER_KEY_PROVIDER.CURSOR:
      return anthropic || openai || google;
    case PROVIDER_KEY_PROVIDER.GOOGLE:
      return anthropic || openai || cursor;
  }
}

export function providerKeyHint(key: Redacted.Redacted<string>): string {
  return pastedKeyHint(Redacted.value(key));
}

export const validateProviderApiKey = /* @__PURE__ */ Effect.fnUntraced(function* (
  provider: ProviderKeyProvider,
  key: Redacted.Redacted<string>,
): Effect.fn.Return<ProviderKeyChecked, never, HttpClient.HttpClient> {
  const client = yield* HttpClient.HttpClient;
  const check = PROVIDER_KEY_CHECKS[provider];

  const request = HttpClientRequest.get(check.url).pipe(
    HttpClientRequest.setHeaders(check.headers(Redacted.value(key))),
  );

  return yield* client.execute(request).pipe(
    Effect.flatMap((response) =>
      response.status === HTTP_OK
        ? Effect.succeed(UNVERIFIED)
        : HttpClientResponse.schemaBodyJson(RefusalSchema)(response).pipe(
            Effect.map(({ error }) => error),
            Effect.orElseSucceed((): Refusal => ({})),
            Effect.map(
              (error) =>
                check.refusal?.(response.status, error) ??
                (KEY_REFUSED_STATUSES.has(response.status) ? INVALID : UNVERIFIED),
            ),
          ),
    ),
    Effect.scoped,
    Effect.timeout(KEY_CHECK_TIMEOUT),
    Effect.orElseSucceed(() => UNVERIFIED),
  );
});
