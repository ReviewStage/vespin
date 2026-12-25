import { it } from "@effect/vitest";
import {
  FAST_ACCESS,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { Effect, Fiber, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect } from "vitest";
import { validateProviderApiKey } from "./provider-key-check.js";

const KEY = "test-key-0000000000000000000000000000abcd";

const INVALID = { refused: PROVIDER_KEY_STATUS.INVALID };

const checked = (provider: ProviderKeyProvider, respond: () => Response | Promise<Response>) => {
  const client = recordingHttpClient(respond);

  return {
    requests: client.requests,
    check: validateProviderApiKey(provider, Redacted.make(KEY)).pipe(Effect.provide(client.layer)),
  };
};

const geminiInvalid = {
  error: {
    code: 400,
    message: "API key not valid. Please pass a valid API key.",
    status: "INVALID_ARGUMENT",
    details: [
      { "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID" },
      { "@type": "type.googleapis.com/google.rpc.LocalizedMessage", locale: "en-US" },
    ],
  },
};

const scopeMissing = {
  error: {
    message:
      "You have insufficient permissions for this operation. Missing scopes: api.model.read.",
  },
};

const anthropicError = (type: string, message: string) => ({
  type: "error",
  error: { type, message },
});

describe.each([
  {
    provider: PROVIDER_KEY_PROVIDER.OPENAI,
    method: "GET",
    url: "https://api.openai.com/v1/models",
    header: "authorization",
    sent: `Bearer ${KEY}`,
    answers: [
      { said: "a model list", status: 200, body: { data: [] }, reads: {} },
      { said: "a wrong key", status: 401, body: { error: { message: "Wrong" } }, reads: INVALID },
      { said: "a bare refusal", status: 403, body: {}, reads: INVALID },
      { said: "a missing scope", status: 403, body: scopeMissing, reads: {} },
      { said: "a bad request", status: 400, body: {}, reads: {} },
      { said: "a rate limit", status: 429, body: {}, reads: {} },
      { said: "an outage", status: 503, body: {}, reads: {} },
    ],
  },
  {
    provider: PROVIDER_KEY_PROVIDER.GOOGLE,
    method: "GET",
    url: "https://generativelanguage.googleapis.com/v1beta/models",
    header: "x-goog-api-key",
    sent: KEY,
    answers: [
      { said: "a model list", status: 200, body: { models: [] }, reads: {} },
      { said: "an invalid key", status: 400, body: geminiInvalid, reads: INVALID },
      {
        said: "another bad request",
        status: 400,
        body: { error: { message: "User location is not supported for the API use." } },
        reads: {},
      },
      { said: "no credential", status: 401, body: {}, reads: INVALID },
      { said: "a refusal", status: 403, body: { error: { message: "Leaked" } }, reads: INVALID },
      { said: "a rate limit", status: 429, body: {}, reads: {} },
      { said: "an outage", status: 503, body: {}, reads: {} },
    ],
  },
  {
    provider: PROVIDER_KEY_PROVIDER.CURSOR,
    method: "GET",
    url: "https://api.cursor.com/v1/models",
    header: "authorization",
    sent: `Bearer ${KEY}`,
    answers: [
      { said: "a model list", status: 200, body: { items: [] }, reads: {} },
      { said: "a wrong key", status: 401, body: {}, reads: INVALID },
      {
        said: "an account without the API",
        status: 403,
        body: { error: { code: "feature_unavailable", message: "Not available." } },
        reads: {},
      },
      {
        said: "a free plan",
        status: 403,
        body: { error: { code: "plan_required", message: "Please upgrade to Pro." } },
        reads: { refused: PROVIDER_KEY_STATUS.INELIGIBLE },
      },
      { said: "an outage", status: 503, body: {}, reads: {} },
    ],
  },
  {
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    method: "POST",
    url: "https://api.anthropic.com/v1/messages",
    header: "x-api-key",
    sent: KEY,
    answers: [
      { said: "a message", status: 200, body: {}, reads: { fastAccess: FAST_ACCESS.ENABLED } },
      {
        said: "no fast mode",
        status: 429,
        body: anthropicError("rate_limit_error", "This exceeds your rate limit of 0 fast mode"),
        reads: { fastAccess: FAST_ACCESS.NOT_ENABLED },
      },
      {
        said: "a wrong key",
        status: 401,
        body: anthropicError("authentication_error", "invalid x-api-key"),
        reads: INVALID,
      },
      {
        said: "a key without permission",
        status: 403,
        body: anthropicError("permission_error", "Your API key does not have permission."),
        reads: INVALID,
      },
      { said: "a 403 that names no key error", status: 403, body: {}, reads: {} },
      {
        said: "spent credit",
        status: 400,
        body: anthropicError("invalid_request_error", "Your credit balance is too low"),
        reads: { refused: PROVIDER_KEY_STATUS.QUOTA_EXCEEDED },
      },
      { said: "an outage", status: 503, body: {}, reads: {} },
    ],
  },
])("checking a key with $provider", ({ provider, method, url, header, sent, answers }) => {
  it.effect.each(answers)("reads $status, $said", ({ status, body, reads }) =>
    Effect.gen(function* () {
      const { check, requests } = checked(provider, () => jsonResponse(body, status));

      expect(yield* check).toEqual(reads);
      expect(
        requests.map((request) => [request.method, request.url, request.headers.get(header)]),
      ).toEqual([[method, url, sent]]);
    }),
  );

  it.effect("leaves the key alone when the network fails", () =>
    Effect.gen(function* () {
      const { check } = checked(provider, () => Promise.reject(new Error("offline")));

      expect(yield* check).toEqual({});
    }),
  );

  it.effect("leaves the key alone when no answer comes in time", () =>
    Effect.gen(function* () {
      const { check } = checked(provider, () => new Promise<Response>(() => undefined));
      const waiting = yield* Effect.forkChild(check);
      yield* TestClock.adjust("8 seconds");

      expect(yield* Fiber.join(waiting)).toEqual({});
    }),
  );
});
