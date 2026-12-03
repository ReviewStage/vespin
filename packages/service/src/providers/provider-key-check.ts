import { AGENT_FALLBACK_CHOICE, MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  FAST_ACCESS,
  type FastAccess,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_REJECTION,
  type ProviderKeyProvider,
  pastedKeyHint,
} from "@repo/features/provider-key-wire";
import { Duration, Effect, Option, Redacted } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { providerModelOf } from "./model-catalog.js";

/**
 * provider-key-check.ts -- whether a provider accepts a key, asked before an account's own key is kept.
 *
 * One authenticated read that bills nothing: Anthropic's and OpenAI's list
 * of models, Cursor's read of the key's own owner, and Google's list of
 * Gemini's models. A 200 is a key the provider accepts; a 401 or a 403 is one it
 * refuses, as is Google's 400, which is how its API answers a key it does
 * not know; anything else, a failure to connect, or no answer inside the
 * deadline is a provider that could not be asked, which keeps nothing and
 * may be tried again. The provider's body is never read and nothing of the
 * exchange is logged, since a provider's refusal can echo part of the key.
 *
 * A key spelled as another provider's is refused before it is sent
 * anywhere, so an Anthropic key pasted into OpenAI's row never reaches
 * OpenAI, and neither reaches Cursor.
 *
 * An Anthropic key is also asked whether its organization may run fast
 * mode, which Anthropic grants organization by organization and offers no
 * read of: one fast request for one output token, a fraction of a cent on
 * the key, sent beside the check above rather than after it, so a save
 * waits on the slower of the two and stays inside the desktop's deadline. A 200 is an organization granted
 * fast mode, and Anthropic's 429 against a fast limit of 0 is one never
 * granted it; anything else says neither, and the key is kept without an
 * answer. That 429's body is read for its words and for nothing else.
 *
 * A Gemini key is also asked whether it may run the model a Google key
 * starts agents on (`AGENT_FALLBACK_CHOICE`, Gemini 4 Neon), because Google
 * answers its list of models for any key it knows, and "A `200 OK` response
 * from `models.list` doesn't guarantee that inference calls … are enabled
 * for your project" (https://aistudio.google.com/docs/troubleshooting.md),
 * while "Gemini 4 Neon is not available on the Free tier"
 * (https://aistudio.google.com/docs/models/gemini-4-neon.md). Google's docs
 * name no free call that checks this (`countTokens` only "Runs a model's
 * tokenizer"), so it is one `generateContent` for one output token at the
 * least thinking Gemini 4 takes, a fraction of a cent on a billed key and
 * nothing on a key Google refuses, sent once per save beside the check
 * above. Only a refusal's status and Google's documented words for it are
 * read (`MODEL_REFUSALS`): a free tier or billing to set up, Prepay credit
 * run out, a key Google
 * refuses unrestricted, one blocked as leaked, and a project needing
 * verification or payment. A 200, any other answer, a failure to connect,
 * or no answer in time leaves the check above's answer standing.
 */

const GEMINI_ORIGIN = "https://generativelanguage.googleapis.com";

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
  [PROVIDER_KEY_PROVIDER.GOOGLE]: {
    URL: `${GEMINI_ORIGIN}/v1beta/models?pageSize=1`,
  },
} as const;

/** The one fast request a fast check sends: the model our fast versions lead with, at its least effort, for one token. */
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

/** The one Gemini request a model check sends: the model a Google key starts agents on, at its least thinking, for one token. */
const MODEL_CHECK = {
  MODEL: providerModelOf(AGENT_FALLBACK_CHOICE[MODEL_PROVIDER.GOOGLE].model)?.modelId,
  BODY: {
    contents: [{ role: "user", parts: [{ text: "Hi" }] }],
    generationConfig: { maxOutputTokens: 1, thinkingConfig: { thinkingLevel: "LOW" } },
  },
} as const;

/** How long a model check is given: less than the check's own, as the fast check is. */
const MODEL_CHECK_TIMEOUT = Duration.seconds(8);

/** Anthropic's words, in a 429's body, for an organization fast mode was never enabled for: a fast limit of 0. */
const FAST_LIMIT_ZERO = /rate limit of 0 fast mode/iu;

/** How long a fast check is given: less than the check's own, so the save it rides beside answers inside the desktop's deadline even where both are slow. */
const FAST_CHECK_TIMEOUT = Duration.seconds(8);

/** How long the provider is given to answer before the save is answered unreachable. */
const CHECK_TIMEOUT = Duration.seconds(10);

/** Every Anthropic key's own prefix; an OpenAI key begins `sk-` without it, and a Cursor key `crsr_`. */
const ANTHROPIC_KEY_PREFIX = "sk-ant-";
const OPENAI_KEY_PREFIX = "sk-";
const CURSOR_KEY_PREFIX = "crsr_";

/** What a check answers: the key accepted, or why it is not kept. */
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

export type ProviderKeyCheck = (typeof PROVIDER_KEY_CHECK)[keyof typeof PROVIDER_KEY_CHECK];

const HTTP_STATUS = {
  OK: 200,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  PAYMENT_REQUIRED: 402,
  FORBIDDEN: 403,
  TOO_MANY_REQUESTS: 429,
} as const;

/** What a Gemini refusal says of the key, by its status and words. */
type ModelRefusal = (typeof PROVIDER_KEY_CHECK)[
  | "INVALID"
  | "NEEDS_BILLING"
  | "OUT_OF_CREDIT"
  | "UNRESTRICTED_KEY"
  | "LEAKED_KEY"
  | "NEEDS_VERIFICATION"];

/**
 * Google's refusals of a model check, first match wins, each from its own
 * page: https://aistudio.google.com/docs/api-errors.md (402
 * `payment_required`, "Your Prepay credit balance is depleted", 400 `failed_precondition` "for example, disabled
 * billing", 403 `permission_denied`),
 * https://aistudio.google.com/docs/troubleshooting.md#project-unavailable
 * ("reported as leaked", `FREE_TIER_VERIFICATION_REQUIRED`,
 * "citing an outstanding balance", **Free tier unavailable**), and
 * https://aistudio.google.com/docs/api-key.md ("rejects requests from
 * **unrestricted standard keys**"). A free-tier project asking a paid-only
 * model is refused with a 429 against a limit of 0. The words are matched
 * whatever shape Google wraps them in, and a 400 none of these words name
 * is no answer, since it may be our request Google refused rather than the
 * key. Note that "blocked" alone is not read as leaked, because Google also
 * blocks a key its own restrictions keep from the caller.
 */
const MODEL_REFUSALS: ReadonlyArray<{
  readonly statuses: ReadonlyArray<number>;
  /** The words that name it; any answer at its status where none are given. */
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
    statuses: [HTTP_STATUS.UNAUTHORIZED, HTTP_STATUS.FORBIDDEN],
    refusal: PROVIDER_KEY_CHECK.INVALID,
  },
];

/** The refusal Google's answer to a model check names, by its status and words; nothing where it names none. */
function modelRefusalOf(status: number, text: string): ModelRefusal | undefined {
  return MODEL_REFUSALS.find(
    (each) => each.statuses.includes(status) && (each.words?.test(text) ?? true),
  )?.refusal;
}

/** Whether the key is spelled as another provider's. */
function spelledForOther(provider: ProviderKeyProvider, key: string): boolean {
  const anthropic = key.startsWith(ANTHROPIC_KEY_PREFIX);
  const openai = !anthropic && key.startsWith(OPENAI_KEY_PREFIX);
  const cursor = key.startsWith(CURSOR_KEY_PREFIX);

  switch (provider) {
    case PROVIDER_KEY_PROVIDER.ANTHROPIC:
      return openai || cursor;
    case PROVIDER_KEY_PROVIDER.OPENAI:
      return anthropic || cursor;
    case PROVIDER_KEY_PROVIDER.CURSOR:
      return anthropic || openai;
    case PROVIDER_KEY_PROVIDER.GOOGLE:
      return anthropic || openai || cursor;
  }
}

function checkRequest(
  provider: ProviderKeyProvider,
  key: Redacted.Redacted<string>,
): HttpClientRequest.HttpClientRequest {
  switch (provider) {
    case PROVIDER_KEY_PROVIDER.ANTHROPIC: {
      const check = PROVIDER_CHECK[PROVIDER_KEY_PROVIDER.ANTHROPIC];

      // The key is revealed here alone, into the one header the provider reads it from.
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

    // The key goes in Google's own header, never the query, so no address that may be logged carries it.
    case PROVIDER_KEY_PROVIDER.GOOGLE:
      return HttpClientRequest.get(PROVIDER_CHECK[PROVIDER_KEY_PROVIDER.GOOGLE].URL).pipe(
        HttpClientRequest.setHeaders({ "x-goog-api-key": Redacted.value(key) }),
      );
  }
}

/** The hint an account is shown of a key: its prefix and its last four characters, as `sk-ant-…abcd`. */
export function providerKeyHint(key: Redacted.Redacted<string>): string {
  return pastedKeyHint(Redacted.value(key));
}

/**
 * Asks Gemini to run the model a Google key starts agents on, for one
 * token: the refusal its answer names, or nothing where it ran, named none,
 * or never answered. The key is revealed here alone, into Google's own header.
 */
const checkGeminiModel = /* @__PURE__ */ Effect.fnUntraced(function* (
  client: HttpClient.HttpClient,
  key: Redacted.Redacted<string>,
): Effect.fn.Return<ModelRefusal | undefined> {
  if (MODEL_CHECK.MODEL === undefined) return undefined;

  const request = HttpClientRequest.post(
    `${GEMINI_ORIGIN}/v1beta/models/${MODEL_CHECK.MODEL}:generateContent`,
  ).pipe(
    HttpClientRequest.setHeaders({ "x-goog-api-key": Redacted.value(key) }),
    HttpClientRequest.bodyJsonUnsafe(MODEL_CHECK.BODY),
  );

  // Note that a 200's body is never read, and a refusal's only for its words, because a refusal can echo part of the key.
  const answered = yield* client.execute(request).pipe(
    Effect.flatMap((response) =>
      response.status === HTTP_STATUS.OK
        ? Effect.succeed(undefined)
        : Effect.map(response.text, (text) => modelRefusalOf(response.status, text)),
    ),
    Effect.scoped,
    Effect.timeout(MODEL_CHECK_TIMEOUT),
    Effect.option,
  );

  return Option.getOrUndefined(answered);
});

/** Asks the provider whether it accepts the key, over the ambient client; never fails, since every outcome is an answer. */
export const checkProviderKey = /* @__PURE__ */ Effect.fnUntraced(function* (
  provider: ProviderKeyProvider,
  key: Redacted.Redacted<string>,
): Effect.fn.Return<ProviderKeyCheck, never, HttpClient.HttpClient> {
  if (spelledForOther(provider, Redacted.value(key))) return PROVIDER_KEY_CHECK.WRONG_PROVIDER;

  const client = yield* HttpClient.HttpClient;

  // A request that failed or timed out is no answer, and its cause is dropped unread.
  const [answered, modelRefused] = yield* Effect.all(
    [
      client.execute(checkRequest(provider, key)).pipe(
        Effect.map((response) => response.status),
        Effect.scoped,
        Effect.timeout(CHECK_TIMEOUT),
        Effect.option,
        Effect.map(Option.getOrUndefined),
      ),
      provider === PROVIDER_KEY_PROVIDER.GOOGLE
        ? checkGeminiModel(client, key)
        : Effect.succeed(undefined),
    ],
    { concurrency: "unbounded" },
  );

  // Note that Gemini's refusal to run the model wins, since it says more of the key than its list of models can.
  if (modelRefused !== undefined) return modelRefused;

  if (answered === HTTP_STATUS.OK) return PROVIDER_KEY_CHECK.ACCEPTED;

  if (answered === HTTP_STATUS.UNAUTHORIZED || answered === HTTP_STATUS.FORBIDDEN) {
    return PROVIDER_KEY_CHECK.INVALID;
  }

  // Note that Google answers a key it does not know with a 400, which no other provider's check is answered for a key.
  if (answered === HTTP_STATUS.BAD_REQUEST && provider === PROVIDER_KEY_PROVIDER.GOOGLE) {
    return PROVIDER_KEY_CHECK.INVALID;
  }

  return PROVIDER_KEY_CHECK.UNREACHABLE;
});

/**
 * Asks Anthropic whether the key's organization may run fast mode, over the
 * ambient client: enabled, not enabled, or nothing where the answer says
 * neither or never came. Never fails, since a key is kept either way.
 */
export const checkFastAccess = /* @__PURE__ */ Effect.fnUntraced(function* (
  key: Redacted.Redacted<string>,
): Effect.fn.Return<FastAccess | undefined, never, HttpClient.HttpClient> {
  // A key spelled as OpenAI's is never sent to Anthropic, as the check above refuses it unsent.
  if (spelledForOther(PROVIDER_KEY_PROVIDER.ANTHROPIC, Redacted.value(key))) return undefined;
  const client = yield* HttpClient.HttpClient;

  // The key is revealed here alone, into the one header the provider reads it from.
  const request = HttpClientRequest.post(FAST_CHECK.URL).pipe(
    HttpClientRequest.setHeaders({
      "x-api-key": Redacted.value(key),
      "anthropic-version": PROVIDER_CHECK[PROVIDER_KEY_PROVIDER.ANTHROPIC].VERSION,
      "anthropic-beta": FAST_CHECK.BETA,
    }),
    HttpClientRequest.bodyJsonUnsafe(FAST_CHECK.BODY),
  );

  // Note that only a 429's body is read, and only for the limit's words, because a refusal can echo part of the key.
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
