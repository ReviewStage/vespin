import { assert, it } from "@effect/vitest";
import { InstaboxAuthError, InstaboxError, InstaboxQuotaError } from "@insforge/instabox-sdk";
import {
  ApiError,
  InvalidArgumentError,
  NotFoundError,
  PermissionDeniedError,
  SailError,
} from "@sailresearch/sdk";
import { Duration } from "effect";
import { REFUSAL } from "../refusal.js";
import { instaboxRefusal, sailRefusal } from "./refusals.js";

it.each([
  {
    said: "a refused permission is the deployment's credential, whatever its words",
    error: new PermissionDeniedError("forbidden"),
    answered: { code: REFUSAL.CREDENTIAL, retryable: false },
  },
  {
    said: "an invalid argument is unavailable by its class, whatever its words",
    error: new InvalidArgumentError("invalid API key"),
    answered: { code: REFUSAL.UNAVAILABLE, retryable: false },
  },
  {
    said: "anything the provider cannot find is gone by its class, whatever its words",
    error: new NotFoundError("checkpoint sbcp_1 not found"),
    answered: { code: REFUSAL.GONE, retryable: false },
  },
  {
    said: "a quota the account set is a plan limit, never taken again",
    error: new ApiError("quota exceeded", {
      status: 402,
      body: { error: { type: "quota_exceeded_error" } },
    }),
    answered: { code: REFUSAL.PLAN_LIMIT, retryable: false, limit: "quota_exceeded_error" },
  },
  {
    said: "a rate limit is taken again",
    error: new ApiError("slow down", { status: 429, retryable: true }),
    answered: { code: REFUSAL.UNAVAILABLE, retryable: true },
  },
  {
    said: "any other SDK failure is unavailable as the SDK says",
    error: new SailError("transport reset", "Transport", { retryable: true }),
    answered: { code: REFUSAL.UNAVAILABLE, retryable: true },
  },
])("sail: $said", ({ error, answered }) => {
  assert.deepEqual(sailRefusal(error), answered);
});

it.each([
  {
    said: "a quota the plan sets is a plan limit, never taken again",
    error: new InstaboxQuotaError("machine cap reached", { status: 429, code: "quota_exceeded" }),
    answered: { code: REFUSAL.PLAN_LIMIT, retryable: false, limit: "quota_exceeded" },
  },
  {
    said: "a limit that waiting resolves is taken again",
    error: new InstaboxQuotaError("too many in flight", { status: 429, code: "concurrency_limit" }),
    answered: { code: REFUSAL.UNAVAILABLE, retryable: true, wait: { after: undefined } },
  },
  {
    said: "a start over the plan's rate is taken again after the seconds it names",
    error: new InstaboxQuotaError("too many starts", {
      status: 429,
      code: "rate_limited",
      retryable: true,
      retryAfterSeconds: 12,
    }),
    answered: {
      code: REFUSAL.UNAVAILABLE,
      retryable: true,
      wait: { after: Duration.seconds(12) },
    },
  },
  {
    said: "a bare 429 with no limit code is taken again, never read as a plan limit",
    error: new InstaboxQuotaError("Too Many Requests", { status: 429, code: "http_429" }),
    answered: { code: REFUSAL.UNAVAILABLE, retryable: true, wait: { after: undefined } },
  },
  {
    said: "a refused key is the deployment's credential, never taken again",
    error: new InstaboxAuthError("API key has expired", { status: 401, code: "api_key_expired" }),
    answered: { code: REFUSAL.CREDENTIAL, retryable: false },
  },
  {
    said: "a machine the provider cannot find is gone",
    error: new InstaboxError("machine not found", { status: 404, code: "not_found" }),
    answered: { code: REFUSAL.GONE, retryable: false },
  },
])("instabox: $said", ({ error, answered }) => {
  assert.deepEqual(instaboxRefusal(error), answered);
});
