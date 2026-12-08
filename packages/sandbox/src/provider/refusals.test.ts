import { assert, it } from "@effect/vitest";
import { InstaboxAuthError, InstaboxError, InstaboxQuotaError } from "@insforge/instabox-sdk";
import { REFUSAL } from "../refusal.js";
import { instaboxRefusal, vercelRefusal } from "./refusals.js";

it.each([
  {
    said: "a quota the plan sets is a plan limit, never taken again",
    error: new InstaboxQuotaError("machine cap reached", { status: 429, code: "quota_exceeded" }),
    answered: { code: REFUSAL.PLAN_LIMIT, retryable: false, limit: "quota_exceeded" },
  },
  {
    said: "a limit that waiting resolves is taken again",
    error: new InstaboxQuotaError("too many in flight", { status: 429, code: "concurrency_limit" }),
    answered: { code: REFUSAL.UNAVAILABLE, retryable: true },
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

it("vercel: a create its adapter rewrapped as an authentication failure is the deployment's credential", () => {
  const rewrapped = new Error("Vercel authentication failed: Unauthorized token");

  assert.deepEqual(vercelRefusal(rewrapped), { code: REFUSAL.CREDENTIAL, retryable: false });
});
