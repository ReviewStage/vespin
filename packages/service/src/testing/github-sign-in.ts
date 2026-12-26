import assert from "node:assert/strict";
import { Schema } from "effect";
import type { WireValue } from "../core.js";

export const SERVICE_URL = "https://vespin.dev";

const GITHUB_CODE = "github-code-under-test";
export const GITHUB_TOKEN = "ghu_signed-in-token-under-test";
const GITHUB_EMAIL = "octo@github.test";

export const PKCE = {
  verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
  challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
} as const;

const decodeStarted = Schema.decodeUnknownSync(Schema.Struct({ url: Schema.String }));

interface Auth {
  readonly handler: (request: Request) => Promise<Response>;
}

function json(body: WireValue): Response {
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
}

export function fakeGitHub(input: string | URL | Request): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : input);

  if (url.href === "https://github.com/login/oauth/access_token") {
    return Promise.resolve(json({ access_token: GITHUB_TOKEN, token_type: "bearer" }));
  }

  if (url.href === "https://api.github.com/user") {
    return Promise.resolve(json({ id: 4242, login: "octocat", email: null }));
  }

  if (url.href === "https://api.github.com/user/emails") {
    return Promise.resolve(json([{ email: GITHUB_EMAIL, primary: true, verified: true }]));
  }

  throw new Error(`this test reaches no network: ${url.href}`);
}

function cookiesFrom(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

export function location(response: Response): URL {
  const next = response.headers.get("location");
  assert.ok(next, `expected a redirect, got ${response.status}`);

  return new URL(next, SERVICE_URL);
}

export function navigate(auth: Auth, url: URL | string, cookie?: string): Promise<Response> {
  const navigation = { accept: "text/html", "sec-fetch-mode": "navigate" };

  return auth.handler(
    new Request(url, { headers: cookie === undefined ? navigation : { ...navigation, cookie } }),
  );
}

export function post(
  auth: Auth,
  path: string,
  body: Readonly<Record<string, string>>,
  headers: Readonly<Record<string, string>> = {},
): Promise<Response> {
  return auth.handler(
    new Request(`${SERVICE_URL}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
}

export async function socialSignIn(
  auth: Auth,
  loginPage: URL,
): Promise<{ browser: string; next: URL }> {
  const started = await post(
    auth,
    "/sign-in/social",
    { provider: "github", oauth_query: loginPage.search.slice(1) },
    { origin: SERVICE_URL },
  );

  const github = new URL(decodeStarted(await started.json()).url);
  const callback = new URL(github.searchParams.get("redirect_uri") ?? "");
  callback.searchParams.set("code", GITHUB_CODE);
  callback.searchParams.set("state", github.searchParams.get("state") ?? "");
  const landed = await navigate(auth, callback, cookiesFrom(started));

  return { browser: cookiesFrom(landed), next: location(landed) };
}
