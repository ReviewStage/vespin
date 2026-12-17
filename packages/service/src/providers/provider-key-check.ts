import {
  FAST_ACCESS,
  type FastAccess,
  PROVIDER_KEY_PROVIDER,
  type ProviderKeyProvider,
  pastedKeyHint,
} from "@repo/features/provider-key-wire";
import { Duration, Effect, Option, Redacted } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

const FAST_CHECK = {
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

const FAST_CHECK_TIMEOUT = Duration.seconds(8);

const ANTHROPIC_KEY_PREFIX = "sk-ant-";
const OPENAI_KEY_PREFIX = "sk-";
const CURSOR_KEY_PREFIX = "crsr_";
const GOOGLE_KEY_PREFIX = "AIza";

const HTTP_STATUS = {
  OK: 200,
  TOO_MANY_REQUESTS: 429,
} as const;

export function spelledForOther(
  provider: ProviderKeyProvider,
  key: Redacted.Redacted<string>,
): boolean {
  const revealed = Redacted.value(key);
  const anthropic = revealed.startsWith(ANTHROPIC_KEY_PREFIX);
  const openai = !anthropic && revealed.startsWith(OPENAI_KEY_PREFIX);
  const cursor = revealed.startsWith(CURSOR_KEY_PREFIX);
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

export const checkFastAccess = /* @__PURE__ */ Effect.fnUntraced(function* (
  key: Redacted.Redacted<string>,
): Effect.fn.Return<FastAccess | undefined, never, HttpClient.HttpClient> {
  if (spelledForOther(PROVIDER_KEY_PROVIDER.ANTHROPIC, key)) return undefined;
  const client = yield* HttpClient.HttpClient;

  const request = HttpClientRequest.post(FAST_CHECK.URL).pipe(
    HttpClientRequest.setHeaders({
      "x-api-key": Redacted.value(key),
      "anthropic-version": FAST_CHECK.VERSION,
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
