import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { Effect } from "effect";
import { test } from "vitest";
import { sentTelemetry } from "../testing/sent-telemetry.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "./http.js";
import { type CookieOriginGuard, cookieOriginGuard } from "./origin-guard.js";

const PRODUCTION_ORIGIN = "https://vespin.dev";

const PRODUCTION = {
  VERCEL_ENV: "production",
  VERCEL_URL: "vespin-abc123-stage-review.vercel.app",
  BETTER_AUTH_URL: PRODUCTION_ORIGIN,
} as const;

const PREVIEW_ORIGIN = "https://vespin-def456-stage-review.vercel.app";
const PREVIEW_BRANCH_ORIGIN = "https://vespin-git-feature-stage-review.vercel.app";

const DEV_SERVER_ORIGIN = "http://localhost:5173";

const FOREIGN_ORIGIN = "https://evil.example";

const SESSION_COOKIE = "__Secure-better-auth.session_token=session-cookie-value";

const COOKIE_ROUTE = HOSTED_SERVICE_PATH.WORKSPACES_RENAME;

const REFUSED = {
  status: HOSTED_HTTP_STATUS.FORBIDDEN,
  body: { error: HOSTED_API_ERROR.NOT_PERMITTED },
} as const;

function request(
  path: string,
  init: { method?: string; headers?: Record<string, string> } = {},
): Request {
  return new Request(new URL(path, PRODUCTION_ORIGIN), {
    method: init.method ?? "POST",
    headers: init.headers ?? {},
  });
}

function cookiePost(path: string, headers: Record<string, string> = {}): Request {
  return request(path, { headers: { cookie: SESSION_COOKIE, ...headers } });
}

async function verdict(guard: CookieOriginGuard, sent: Request) {
  const refusal = guard(sent);

  if (refusal === undefined) return undefined;

  return { status: refusal.status, body: await refusal.json() };
}

test("a cookie POST that names no origin is refused with the hosted vocabulary's not-permitted", async () => {
  const guard = cookieOriginGuard(PRODUCTION, () => undefined);

  assert.deepEqual(await verdict(guard, cookiePost(COOKIE_ROUTE)), REFUSED);
  assert.deepEqual(
    await verdict(guard, cookiePost(COOKIE_ROUTE, { "sec-fetch-site": "cross-site" })),
    REFUSED,
  );
  assert.deepEqual(
    await verdict(guard, cookiePost(COOKIE_ROUTE, { "sec-fetch-site": "same-site" })),
    REFUSED,
  );
});

test("a cookie POST from a foreign origin, or one spelled other than a browser spells the deployment's own, is refused, whatever else it says", async () => {
  const guard = cookieOriginGuard(PRODUCTION, () => undefined);

  for (const origin of [
    FOREIGN_ORIGIN,
    "null",
    "http://vespin.dev",
    "https://vespin.dev.evil.example",
    "https://TRYLUKE.dev",
    "https://vespin.dev:443",
    "https://vespin.dev/",
  ]) {
    assert.deepEqual(await verdict(guard, cookiePost(COOKIE_ROUTE, { origin })), REFUSED, origin);
  }

  assert.deepEqual(
    await verdict(
      guard,
      cookiePost(COOKIE_ROUTE, { origin: FOREIGN_ORIGIN, "sec-fetch-site": "same-origin" }),
    ),
    REFUSED,
  );
});

test("a cookie POST is held to its origin whatever Authorization rides beside it", async () => {
  const guard = cookieOriginGuard(PRODUCTION, () => undefined);
  const authorization = "Bearer not-a-signed-session";

  assert.deepEqual(
    await verdict(guard, cookiePost(COOKIE_ROUTE, { authorization, origin: FOREIGN_ORIGIN })),
    REFUSED,
  );
  assert.deepEqual(await verdict(guard, cookiePost(COOKIE_ROUTE, { authorization })), REFUSED);
  assert.equal(
    await verdict(guard, cookiePost(COOKIE_ROUTE, { authorization, origin: PRODUCTION_ORIGIN })),
    undefined,
  );
});

test("a lowercase or unknown method is guarded as a state-changing one", async () => {
  const guard = cookieOriginGuard(PRODUCTION, () => undefined);

  for (const method of ["patch", "PROPFIND"]) {
    const sent = request(COOKIE_ROUTE, {
      method,
      headers: { cookie: SESSION_COOKIE, origin: FOREIGN_ORIGIN },
    });

    assert.deepEqual(await verdict(guard, sent), REFUSED, method);
  }
});

test("every other path is guarded, a provider's return and another spelling of Better Auth's among them", async () => {
  const guard = cookieOriginGuard(PRODUCTION, () => undefined);

  for (const path of [
    HOSTED_SERVICE_PATH.GITHUB_INSTALLED,
    HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS_CONNECTED,
    "/api/auth",
    "/api/authorize",
    "/API/auth/sign-in/social",
    "/api//auth/sign-in/social",
  ]) {
    assert.deepEqual(
      await verdict(guard, cookiePost(path, { origin: FOREIGN_ORIGIN })),
      REFUSED,
      path,
    );
  }
});

test("production holds foreign every origin Better Auth trusts beyond its own", async () => {
  const guard = cookieOriginGuard(PRODUCTION, () => undefined);

  for (const origin of [PREVIEW_ORIGIN, PREVIEW_BRANCH_ORIGIN, DEV_SERVER_ORIGIN]) {
    assert.deepEqual(await verdict(guard, cookiePost(COOKIE_ROUTE, { origin })), REFUSED, origin);
  }
});

test("a cookie POST from an agent's preview page is let through to that same preview host alone", async () => {
  const guard = cookieOriginGuard(PRODUCTION, () => undefined);
  const preview = "https://acme-42-abcdef.vespin.page";
  const other = "https://acme-43-abcdef.vespin.page";

  const toPreview = (origin: string) =>
    new Request(`${preview}/api/previews/proxy/api/auth/sign-in/social`, {
      method: "POST",
      headers: { cookie: SESSION_COOKIE, origin },
    });

  assert.equal(await verdict(guard, toPreview(preview)), undefined);
  assert.deepEqual(await verdict(guard, toPreview(other)), REFUSED);
  assert.deepEqual(await verdict(guard, toPreview("http://acme-42-abcdef.vespin.page")), REFUSED);
  assert.deepEqual(await verdict(guard, cookiePost(COOKIE_ROUTE, { origin: preview })), REFUSED);
  assert.deepEqual(
    await verdict(
      guard,
      new Request("https://evil.example/x", {
        method: "POST",
        headers: { cookie: SESSION_COOKIE, origin: "https://evil.example" },
      }),
    ),
    REFUSED,
  );
});

it.effect(
  "a refusal is counted and logged by its status, reason, and declared path, and nothing of its address, origin, or cookie",
  () =>
    Effect.gen(function* () {
      const reports: Effect.Effect<void>[] = [];
      const guard = cookieOriginGuard(PRODUCTION, (refused) => reports.push(refused));

      const sent = yield* sentTelemetry(
        Effect.suspend(() => {
          guard(cookiePost(`${COOKIE_ROUTE}?token=query-secret`, { origin: FOREIGN_ORIGIN }));
          guard(cookiePost("/api/path-secret", { origin: FOREIGN_ORIGIN }));
          guard(cookiePost(COOKIE_ROUTE, { origin: PRODUCTION_ORIGIN }));

          return Effect.all(reports, { discard: true });
        }),
      );

      const refused = { status: HOSTED_HTTP_STATUS.FORBIDDEN, reason: "cross_site_cookie" };
      const message = "a request was refused early";

      assert.deepEqual(sent.warnings, [
        { message, ...refused, path: COOKIE_ROUTE },
        { message, ...refused, path: "other" },
      ]);
      assert.deepEqual(
        sent.metrics("app.http.early_refusals").map(({ attributes }) => attributes),
        [refused, refused],
      );
    }),
);
