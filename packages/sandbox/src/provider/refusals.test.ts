import { assert, it } from "@effect/vitest";
import {
  ApiError,
  InvalidArgumentError,
  NotFoundError,
  PermissionDeniedError,
  SailError,
} from "@sailresearch/sdk";
import { REFUSAL } from "../refusal.js";
import { sailRefusal, vercelRefusal } from "./refusals.js";

it.each([
  {
    said: "a refused API key is the deployment's credential, never taken again",
    error: new InvalidArgumentError("invalid API key"),
    answered: { code: REFUSAL.CREDENTIAL, retryable: false },
  },
  {
    said: "a key without the permission is the deployment's credential",
    error: new PermissionDeniedError("this API key cannot create Sailboxes"),
    answered: { code: REFUSAL.CREDENTIAL, retryable: false },
  },
  {
    said: "a malformed id is unavailable, never read as gone",
    error: new InvalidArgumentError('sailbox id must start with "sb_"'),
    answered: { code: REFUSAL.UNAVAILABLE, retryable: false },
  },
  {
    said: "a Sailbox the provider cannot find is gone",
    error: new NotFoundError("sailbox sb_1 not found"),
    answered: { code: REFUSAL.GONE, retryable: false },
  },
  {
    said: "a checkpoint the provider cannot find is a gone snapshot",
    error: new NotFoundError("checkpoint sbcp_1 not found"),
    answered: { code: REFUSAL.SNAPSHOT_GONE, retryable: false },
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

it("vercel: a create its adapter rewrapped as an authentication failure is the deployment's credential", () => {
  const rewrapped = new Error("Vercel authentication failed: Unauthorized token");

  assert.deepEqual(vercelRefusal(rewrapped), { code: REFUSAL.CREDENTIAL, retryable: false });
});
