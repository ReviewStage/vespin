import assert from "node:assert/strict";
import { betterAuth } from "better-auth";
import { type MemoryDB, memoryAdapter } from "better-auth/adapters/memory";
import { Schema } from "effect";
import { afterEach, beforeEach, test, vi } from "vitest";
import type { WireValue } from "../core.js";
import { authDatabaseHooks } from "./auth-counts.js";
import { ACCOUNT_TOKEN_STORAGE, DISABLED_AUTH_PATHS, GITHUB_SIGN_IN } from "./auth-policy.js";

const BASE_URL = "https://vespin.dev";
const APP_CLIENT_ID = "Iv1.fixture-app-client";
const APP_CLIENT_SECRET = "fixture-app-client-secret";
const GITHUB_ACCOUNT_ID = "4242";
const GITHUB_EMAIL = "octo@github.test";
const NOW = new Date("2026-10-09T12:00:00.000Z");

const decodeStarted = Schema.decodeUnknownSync(Schema.Struct({ url: Schema.String }));

const GITHUB_TOKEN = "ghu_app-token";
const ID_TOKEN = "header.claims.signature";

function json(body: WireValue): Response {
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
}

async function fakeGitHub(input: string | URL | Request): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : input);

  if (url.href === "https://github.com/login/oauth/access_token") {
    return json({
      token_type: "bearer",
      access_token: GITHUB_TOKEN,
      id_token: ID_TOKEN,
      scope: "",
    });
  }

  if (url.href === "https://api.github.com/user") {
    return json({ id: Number(GITHUB_ACCOUNT_ID), login: "octocat", email: null });
  }

  if (url.href === "https://api.github.com/user/emails") {
    return json([{ email: GITHUB_EMAIL, primary: true, verified: true }]);
  }

  throw new Error(`this test reaches no network: ${url.href}`);
}

const emptyStore = (): MemoryDB => ({ user: [], session: [], account: [], verification: [] });

function authService(store = emptyStore()) {
  return betterAuth({
    baseURL: BASE_URL,
    secret: "fixture-session-secret-of-enough-length",
    database: memoryAdapter(store),
    databaseHooks: authDatabaseHooks,
    account: ACCOUNT_TOKEN_STORAGE,
    disabledPaths: [...DISABLED_AUTH_PATHS],
    socialProviders: {
      github: { clientId: APP_CLIENT_ID, clientSecret: APP_CLIENT_SECRET, ...GITHUB_SIGN_IN },
    },
  });
}

type Auth = ReturnType<typeof authService>;

function cookiesFrom(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

async function startSignIn(auth: Auth) {
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { origin: BASE_URL, "content-type": "application/json" },
      body: JSON.stringify({ provider: "github", callbackURL: "/" }),
    }),
  );

  return {
    authorize: new URL(decodeStarted(await response.json()).url),
    cookie: cookiesFrom(response),
  };
}

async function signIn(auth: Auth) {
  const { authorize, cookie } = await startSignIn(auth);
  const callback = new URL(`${BASE_URL}/api/auth/callback/github`);
  callback.searchParams.set("code", "github-code-under-test");
  callback.searchParams.set("state", authorize.searchParams.get("state") ?? "");

  const landed = await auth.handler(new Request(callback, { headers: { cookie } }));

  assert.equal(landed.status, 302);

  return cookiesFrom(landed);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubGlobal("fetch", fakeGitHub);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("the auth service hands no browser the GitHub token: the token endpoints are not served", async () => {
  const auth = authService();
  const cookie = await signIn(auth);

  for (const path of ["/get-access-token", "/refresh-token"]) {
    const response = await auth.handler(
      new Request(`${BASE_URL}/api/auth${path}`, {
        method: "POST",
        headers: { origin: BASE_URL, "content-type": "application/json", cookie },
        body: JSON.stringify({ providerId: "github" }),
      }),
    );

    assert.equal(response.status, 404, path);
    assert.equal((await response.text()).includes(GITHUB_TOKEN), false);
  }
});

test("neither a first sign-in nor a later one stores the provider's id_token", async () => {
  const store = emptyStore();
  const auth = authService(store);

  for (const time of ["first", "later"]) {
    await signIn(auth);
    assert.deepEqual(
      store["account"]?.map((account) => account["idToken"]),
      [null],
      time,
    );
  }
});
