import assert from "node:assert/strict";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { test } from "vitest";
import { authDeployment } from "./auth-deployment.js";

const PRODUCTION_URL = "https://vespin.dev";

const PRODUCTION = {
  VERCEL_ENV: "production",
  VERCEL_URL: "vespin-abc123-other.vercel.app",
  BETTER_AUTH_URL: PRODUCTION_URL,
  BETTER_AUTH_PROXY_SECRET: "shared",
} as const;

async function productionTrusts(origin: string): Promise<boolean> {
  const deployment = authDeployment(PRODUCTION);

  const auth = betterAuth({
    baseURL: deployment.baseURL,
    trustedOrigins: deployment.trustedOrigins,
    secret: "production-session-secret-of-enough-length",
    database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
  });

  return (await auth.$context).isTrustedOrigin(origin);
}

test("production trusts no other host", async () => {
  assert.equal(await productionTrusts("https://evil-stage-review.vercel.app"), false);
  assert.equal(await productionTrusts("https://luke-abc123xyz-stage-review.vercel.app"), false);
  assert.equal(
    await productionTrusts("https://vespin-abc-stage-review.vercel.app.evil.com"),
    false,
  );
  assert.equal(await productionTrusts("https://vespin-abc-stage-review.evil.com"), false);
  assert.equal(await productionTrusts("http://vespin-abc-stage-review.vercel.app"), false);
  assert.equal(await productionTrusts("http://localhost:3000"), false);
});

test("a blank proxy secret is no secret", () => {
  const deployment = authDeployment({
    VERCEL_ENV: "preview",
    VERCEL_URL: "vespin-abc123-other.vercel.app",
    BETTER_AUTH_URL: PRODUCTION_URL,
    BETTER_AUTH_PROXY_SECRET: "  ",
  });

  assert.equal(deployment.proxySecret, undefined);
  assert.equal(authDeployment({ BETTER_AUTH_PROXY_SECRET: "shared" }).proxySecret, "shared");
});

test("every deployment limits its requests, and a local server does not", () => {
  assert.equal(authDeployment(PRODUCTION).rateLimited, true);
  assert.equal(authDeployment({ ...PRODUCTION, VERCEL_ENV: "preview" }).rateLimited, true);
  assert.equal(authDeployment({}).rateLimited, false);
});
