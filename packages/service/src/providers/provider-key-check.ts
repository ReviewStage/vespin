import { ApiError, GoogleGenAI, ThinkingLevel } from "@google/genai";
import { AGENT_FALLBACK_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  FAST_ACCESS,
  type FastAccess,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_REJECTION,
  type ProviderKeyProvider,
  pastedKeyHint,
} from "@repo/features/provider-key-wire";
import { Duration, Effect, Option, Redacted, Result } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { providerModelOf } from "./model-catalog.js";

const GEMINI_API = {
  BASE_URL: "https://generativelanguage.googleapis.com",
  VERSION: "v1beta",
} as const;

const PROVIDER_CHECK = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: {
    URL: "https://api.anthropic.com/v1/models?limit=1",
    VERSION: "2023-06-01",
  },
  [PROVIDER_KEY_PROVIDER.OPENAI]: {
    URL: "https://api.openai.com/v1/models",
  },
  [PROVIDER_KEY_PROVIDER.CURSOR]: {
    URL: "https://api.cursor.com/v1/me",
  },
} as const;

const FAST_CHECK = {
  URL: "https://api.anthropic.com/v1/messages",
  BETA: "fast-mode-2026-02-01",
  BODY: {
    model: "claude-opus-5-5",
    max_tokens: 1,
    speed: "fast",
    output_config: { effort: "low" },
    messages: [{ role: "user", content: "Hi" }],
  },
} as const;

const GEMINI_CHECK_MODEL =
  providerModelOf(AGENT_FALLBACK_CHOICE[MODEL_PROVIDER.GOOGLE].model)?.modelId ?? "";

const FAST_LIMIT_ZERO = /rate limit of 0 fast mode/iu;

const FAST_CHECK_TIMEOUT = Duration.seconds(8);

const CHECK_TIMEOUT = Duration.seconds(10);

const ANTHROPIC_KEY_PREFIX = "sk-ant-";
const OPENAI_KEY_PREFIX = "sk-";
const CURSOR_KEY_PREFIX = "crsr_";
const GOOGLE_KEY_PREFIX = "AIza";

export const PROVIDER_KEY_CHECK = {
  ACCEPTED: "accepted",
  INVALID: PROVIDER_KEY_REJECTION.INVALID,
  WRONG_PROVIDER: PROVIDER_KEY_REJECTION.WRONG_PROVIDER,
  UNREACHABLE: PROVIDER_KEY_REJECTION.UNREACHABLE,
  NEEDS_BILLING: PROVIDER_KEY_REJECTION.NEEDS_BILLING,
  OUT_OF_CREDIT: PROVIDER_KEY_REJECTION.OUT_OF_CREDIT,
  UNRESTRICTED_KEY: PROVIDER_KEY_REJECTION.UNRESTRICTED_KEY,
  LEAKED_KEY: PROVIDER_KEY_REJECTION.LEAKED_KEY,
  NEEDS_VERIFICATION: PROVIDER_KEY_REJECTION.NEEDS_VERIFICATION,
} as const;

type ProviderKeyCheck = (typeof PROVIDER_KEY_CHECK)[keyof typeof PROVIDER_KEY_CHECK];

export interface ProviderKeyChecked {
  readonly check: ProviderKeyCheck;
  readonly upstreamStatus?: number;
}

function checkedOf(check: ProviderKeyCheck, upstreamStatus?: number): ProviderKeyChecked {
  return upstreamStatus === undefined ? { check } : { check, upstreamStatus };
}

const HTTP_STATUS = {
  OK: 200,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  PAYMENT_REQUIRED: 402,
  FORBIDDEN: 403,
  TOO_MANY_REQUESTS: 429,
} as const;

type ModelRefusal = (typeof PROVIDER_KEY_CHECK)[
  | "INVALID"
  | "NEEDS_BILLING"
  | "OUT_OF_CREDIT"
  | "UNRESTRICTED_KEY"
  | "LEAKED_KEY"
  | "NEEDS_VERIFICATION"];

const MODEL_REFUSALS: ReadonlyArray<{
  readonly statuses: ReadonlyArray<number>;
  readonly words?: RegExp;
  readonly refusal: ModelRefusal;
}> = [
  {
    statuses: [HTTP_STATUS.PAYMENT_REQUIRED],
    refusal: PROVIDER_KEY_CHECK.OUT_OF_CREDIT,
  },
  {
    statuses: [HTTP_STATUS.BAD_REQUEST, HTTP_STATUS.FORBIDDEN],
    words: /\bleaked\b/iu,
    refusal: PROVIDER_KEY_CHECK.LEAKED_KEY,
  },
  {
    statuses: [HTTP_STATUS.BAD_REQUEST, HTTP_STATUS.UNAUTHORIZED, HTTP_STATUS.FORBIDDEN],
    words: /\bunrestricted\b/iu,
    refusal: PROVIDER_KEY_CHECK.UNRESTRICTED_KEY,
  },
  {
    statuses: [HTTP_STATUS.FORBIDDEN],
    words: /FREE_TIER_VERIFICATION_REQUIRED|\bverification\b|outstanding balance/iu,
    refusal: PROVIDER_KEY_CHECK.NEEDS_VERIFICATION,
  },
  {
    statuses: [HTTP_STATUS.TOO_MANY_REQUESTS],
    words: /\blimit\b\W{0,3}0\b/iu,
    refusal: PROVIDER_KEY_CHECK.NEEDS_BILLING,
  },
  {
    statuses: [HTTP_STATUS.BAD_REQUEST, HTTP_STATUS.FORBIDDEN],
    words: /failed_precondition|free.tier|billing/iu,
    refusal: PROVIDER_KEY_CHECK.NEEDS_BILLING,
  },
  {
    statuses: [HTTP_STATUS.BAD_REQUEST],
    words: /API_KEY_INVALID|API key not valid/iu,
    refusal: PROVIDER_KEY_CHECK.INVALID,
  },
  {
    statuses: [HTTP_STATUS.UNAUTHORIZED, HTTP_STATUS.FORBIDDEN],
    refusal: PROVIDER_KEY_CHECK.INVALID,
  },
];

function modelRefusalOf(status: number, text: string): ModelRefusal | undefined {
  return MODEL_REFUSALS.find(
    (each) => each.statuses.includes(status) && (each.words?.test(text) ?? true),
  )?.refusal;
}

function spelledForOther(provider: ProviderKeyProvider, key: string): boolean {
  const anthropic = key.startsWith(ANTHROPIC_KEY_PREFIX);
  const openai = !anthropic && key.startsWith(OPENAI_KEY_PREFIX);
  const cursor = key.startsWith(CURSOR_KEY_PREFIX);
  const google = key.startsWith(GOOGLE_KEY_PREFIX);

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

function checkRequest(
  provider: Exclude<ProviderKeyProvider, typeof PROVIDER_KEY_PROVIDER.GOOGLE>,
  key: Redacted.Redacted<string>,
): HttpClientRequest.HttpClientRequest {
  switch (provider) {
    case PROVIDER_KEY_PROVIDER.ANTHROPIC: {
      const check = PROVIDER_CHECK[PROVIDER_KEY_PROVIDER.ANTHROPIC];

      return HttpClientRequest.get(check.URL).pipe(
        HttpClientRequest.setHeaders({
          "x-api-key": Redacted.value(key),
          "anthropic-version": check.VERSION,
        }),
      );
    }

    case PROVIDER_KEY_PROVIDER.OPENAI:
      return HttpClientRequest.get(PROVIDER_CHECK[PROVIDER_KEY_PROVIDER.OPENAI].URL).pipe(
        HttpClientRequest.bearerToken(Redacted.value(key)),
      );

    case PROVIDER_KEY_PROVIDER.CURSOR:
      return HttpClientRequest.get(PROVIDER_CHECK[PROVIDER_KEY_PROVIDER.CURSOR].URL).pipe(
        HttpClientRequest.bearerToken(Redacted.value(key)),
      );
  }
}

export function providerKeyHint(key: Redacted.Redacted<string>): string {
  return pastedKeyHint(Redacted.value(key));
}

const checkGeminiKey = /* @__PURE__ */ Effect.fnUntraced(function* (
  key: Redacted.Redacted<string>,
): Effect.fn.Return<ProviderKeyChecked> {
  const ai = new GoogleGenAI({
    apiKey: Redacted.value(key),
    vertexai: false,
    httpOptions: {
      baseUrl: GEMINI_API.BASE_URL,
      apiVersion: GEMINI_API.VERSION,
      timeout: Duration.toMillis(CHECK_TIMEOUT),
    },
  });

  const answered = yield* Effect.tryPromise({
    try: (signal) =>
      ai.models.generateContent({
        model: GEMINI_CHECK_MODEL,
        contents: "Hi",
        config: {
          maxOutputTokens: 1,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          abortSignal: signal,
        },
      }),
    catch: (error) => error,
  }).pipe(Effect.timeout(CHECK_TIMEOUT), Effect.result);

  if (Result.isSuccess(answered)) return checkedOf(PROVIDER_KEY_CHECK.ACCEPTED);
  const error = answered.failure;

  if (!(error instanceof ApiError)) return checkedOf(PROVIDER_KEY_CHECK.UNREACHABLE);
  const refused = modelRefusalOf(error.status, error.message);

  if (refused !== undefined) return checkedOf(refused, error.status);

  return checkedOf(
    error.status === HTTP_STATUS.TOO_MANY_REQUESTS
      ? PROVIDER_KEY_CHECK.ACCEPTED
      : PROVIDER_KEY_CHECK.UNREACHABLE,
    error.status,
  );
});

export const checkProviderKey = /* @__PURE__ */ Effect.fnUntraced(function* (
  provider: ProviderKeyProvider,
  key: Redacted.Redacted<string>,
): Effect.fn.Return<ProviderKeyChecked, never, HttpClient.HttpClient> {
  if (spelledForOther(provider, Redacted.value(key))) {
    return checkedOf(PROVIDER_KEY_CHECK.WRONG_PROVIDER);
  }

  if (provider === PROVIDER_KEY_PROVIDER.GOOGLE) return yield* checkGeminiKey(key);

  const client = yield* HttpClient.HttpClient;

  const answered = Option.getOrUndefined(
    yield* client.execute(checkRequest(provider, key)).pipe(
      Effect.map((response) => response.status),
      Effect.scoped,
      Effect.timeout(CHECK_TIMEOUT),
      Effect.option,
    ),
  );

  if (answered === HTTP_STATUS.OK) return checkedOf(PROVIDER_KEY_CHECK.ACCEPTED, answered);

  if (answered === HTTP_STATUS.UNAUTHORIZED || answered === HTTP_STATUS.FORBIDDEN) {
    return checkedOf(PROVIDER_KEY_CHECK.INVALID, answered);
  }

  return checkedOf(PROVIDER_KEY_CHECK.UNREACHABLE, answered);
});

export const checkFastAccess = /* @__PURE__ */ Effect.fnUntraced(function* (
  key: Redacted.Redacted<string>,
): Effect.fn.Return<FastAccess | undefined, never, HttpClient.HttpClient> {
  if (spelledForOther(PROVIDER_KEY_PROVIDER.ANTHROPIC, Redacted.value(key))) return undefined;
  const client = yield* HttpClient.HttpClient;

  const request = HttpClientRequest.post(FAST_CHECK.URL).pipe(
    HttpClientRequest.setHeaders({
      "x-api-key": Redacted.value(key),
      "anthropic-version": PROVIDER_CHECK[PROVIDER_KEY_PROVIDER.ANTHROPIC].VERSION,
      "anthropic-beta": FAST_CHECK.BETA,
    }),
    HttpClientRequest.bodyJsonUnsafe(FAST_CHECK.BODY),
  );

  const answered = yield* client.execute(request).pipe(
    Effect.flatMap((response) =>
      response.status === HTTP_STATUS.TOO_MANY_REQUESTS
        ? Effect.map(response.text, (text) =>
            FAST_LIMIT_ZERO.test(text) ? FAST_ACCESS.NOT_ENABLED : undefined,
          )
        : Effect.succeed(response.status === HTTP_STATUS.OK ? FAST_ACCESS.ENABLED : undefined),
    ),
    Effect.scoped,
    Effect.timeout(FAST_CHECK_TIMEOUT),
    Effect.option,
  );

  return Option.getOrUndefined(answered);
});
