import {
  FAST_ACCESS,
  type FastAccess,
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

const ANTHROPIC_CHECK_TIMEOUT = Duration.seconds(8);

const REFUSED_STATUS: ReadonlyMap<string, ProviderKeyStatus> = new Map([
  ["authentication_error", PROVIDER_KEY_STATUS.INVALID],
  ["permission_error", PROVIDER_KEY_STATUS.INVALID],
  ["billing_error", PROVIDER_KEY_STATUS.QUOTA_EXCEEDED],
]);

const AnthropicRefusalSchema = Schema.Struct({
  error: Schema.Struct({ type: Schema.String, message: Schema.String }),
});

export interface AnthropicKeyChecked {
  readonly fastAccess?: FastAccess;
  readonly refused?: ProviderKeyStatus;
}

const ANTHROPIC_KEY_PREFIX = "sk-ant-";
const OPENAI_KEY_PREFIX = "sk-";
const CURSOR_KEY_PREFIX = "grok_";
const CURSOR_LEGACY_KEY_PREFIX = "crsr_";
const GOOGLE_KEY_PREFIX = "AIza";

const HTTP_OK = 200;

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

function refusalRead({ error }: typeof AnthropicRefusalSchema.Type): AnthropicKeyChecked {
  if (FAST_LIMIT_ZERO.test(error.message)) return { fastAccess: FAST_ACCESS.NOT_ENABLED };

  const refused = CREDIT_SPENT.test(error.message)
    ? PROVIDER_KEY_STATUS.QUOTA_EXCEEDED
    : REFUSED_STATUS.get(error.type);

  return refused === undefined ? {} : { refused };
}

export const checkAnthropicKey = /* @__PURE__ */ Effect.fnUntraced(function* (
  key: Redacted.Redacted<string>,
): Effect.fn.Return<AnthropicKeyChecked, never, HttpClient.HttpClient> {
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
        ? Effect.succeed<AnthropicKeyChecked>({ fastAccess: FAST_ACCESS.ENABLED })
        : Effect.map(
            HttpClientResponse.schemaBodyJson(AnthropicRefusalSchema)(response),
            refusalRead,
          ),
    ),
    Effect.scoped,
    Effect.timeout(ANTHROPIC_CHECK_TIMEOUT),
    Effect.orElseSucceed((): AnthropicKeyChecked => ({})),
  );
});
