import { assert, it } from "@effect/vitest";
import { REFUSAL } from "../refusal.js";
import { vercelRefusal } from "./refusals.js";

it("vercel: a create its adapter rewrapped as an authentication failure is the deployment's credential", () => {
  const rewrapped = new Error("Vercel authentication failed: Unauthorized token");

  assert.deepEqual(vercelRefusal(rewrapped), { code: REFUSAL.CREDENTIAL, retryable: false });
});
