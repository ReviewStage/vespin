import assert from "node:assert/strict";
import { oauthProvider } from "@better-auth/oauth-provider";
import { IOS_OAUTH_CALLBACK_URL } from "@repo/features/ios-sign-in-wire";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { jwt } from "better-auth/plugins";
import { Schema } from "effect";
import { afterEach, beforeEach, test, vi } from "vitest";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  fakeGitHub,
  location,
  navigate,
  PKCE,
  SERVICE_URL,
  socialSignIn,
} from "../testing/github-sign-in.js";
import {
  ACCOUNT_TOKEN_STORAGE,
  DISABLED_AUTH_PATHS,
  denyOAuthClientPrivileges,
  JWT_KEY_STORAGE,
} from "./auth-policy.js";
import { IOS_OAUTH_CLIENT, oauthClientRecord } from "./oauth-clients.js";
import { OFFLINE_TOKEN_ROTATION, offlineTokensOutliveSession } from "./offline-tokens.js";

const NOW = new Date("2026-11-08T12:00:00.000Z");

const MOST_HOPS = 3;

const ERROR_PAGE = `${SERVICE_URL}/api/auth/error`;

const decodeTokens = Schema.decodeUnknownSync(
  Schema.Struct({ access_token: Schema.String, refresh_token: Schema.String }),
);

const decodeUserInfo = Schema.decodeUnknownSync(
  Schema.Struct({ sub: Schema.String, email: Schema.String }),
);

const decodeSession = Schema.decodeUnknownSync(
  Schema.NullOr(Schema.Struct({ user: Schema.Struct({ id: Schema.String }) })),
);

function iosAuth() {
  return betterAuth({
    appName: "Vespin",
    baseURL: SERVICE_URL,
    secret: "ios-sign-in-test-secret-of-enough-length",
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
      jwks: [],
      oauthClient: [oauthClientRecord(IOS_OAUTH_CLIENT, NOW)],
      oauthAccessToken: [],
      oauthRefreshToken: [],
      oauthConsent: [],
      oauthClientResource: [],
      oauthResource: [],
    }),
    account: ACCOUNT_TOKEN_STORAGE,
    disabledPaths: [...DISABLED_AUTH_PATHS],
    socialProviders: {
      github: { clientId: "vespin-github", clientSecret: "github-secret", scope: ["read:user"] },
    },
    plugins: [
      jwt(JWT_KEY_STORAGE),
      oauthProvider({
        loginPage: "/sign-in.html",
        consentPage: "/consent.html",
        allowDynamicClientRegistration: false,
        clientPrivileges: denyOAuthClientPrivileges,
        cachedTrustedClients: new Set([IOS_OAUTH_CLIENT.id]),
        ...OFFLINE_TOKEN_ROTATION,
      }),
      offlineTokensOutliveSession(),
    ],
  });
}

type Auth = ReturnType<typeof iosAuth>;

function form(auth: Auth, path: string, body: Readonly<Record<string, string>>): Promise<Response> {
  return auth.handler(
    new Request(`${SERVICE_URL}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body),
    }),
  );
}

function authorize(auth: Auth, redirectUri: string): Promise<Response> {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: IOS_OAUTH_CLIENT.id,
    redirect_uri: redirectUri,
    scope: "openid profile email offline_access",
    state: "oauth-state",
    code_challenge: PKCE.challenge,
    code_challenge_method: "S256",
  });

  return navigate(auth, `${SERVICE_URL}/api/auth/oauth2/authorize?${query}`);
}

async function signIn(auth: Auth): Promise<{ browser: string; returned: URL }> {
  const loginPage = location(await authorize(auth, IOS_OAUTH_CALLBACK_URL));

  const { browser, next: landed } = await socialSignIn(auth, loginPage);
  let next = landed;

  for (let hop = 0; !next.href.startsWith(IOS_OAUTH_CALLBACK_URL) && hop < MOST_HOPS; hop += 1) {
    next = location(await navigate(auth, next, browser));
  }

  return { browser, returned: next };
}

async function exchange(auth: Auth, returned: URL) {
  const tokens = await form(auth, "/oauth2/token", {
    grant_type: "authorization_code",
    code: returned.searchParams.get("code") ?? "",
    redirect_uri: IOS_OAUTH_CALLBACK_URL,
    client_id: IOS_OAUTH_CLIENT.id,
    code_verifier: PKCE.verifier,
  });

  assert.equal(tokens.status, HOSTED_HTTP_STATUS.OK);

  return decodeTokens(await tokens.json());
}

function refresh(auth: Auth, refreshToken: string): Promise<Response> {
  return form(auth, "/oauth2/token", {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: IOS_OAUTH_CLIENT.id,
  });
}

function revoke(
  auth: Auth,
  token: string,
  hint: "access_token" | "refresh_token",
): Promise<Response> {
  return form(auth, "/oauth2/revoke", {
    token,
    token_type_hint: hint,
    client_id: IOS_OAUTH_CLIENT.id,
  });
}

function userInfo(auth: Auth, accessToken: string): Promise<Response> {
  return auth.handler(
    new Request(`${SERVICE_URL}/api/auth/oauth2/userinfo`, {
      headers: { authorization: `Bearer ${accessToken}` },
    }),
  );
}

async function signedInUserId(auth: Auth, browser: string): Promise<string> {
  const answered = await auth.handler(
    new Request(`${SERVICE_URL}/api/auth/get-session`, { headers: { cookie: browser } }),
  );

  const session = decodeSession(await answered.json());
  assert.ok(session);

  return session.user.id;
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

test("a refresh mints an access token that names the same account, and a revoked token names nobody", async () => {
  const auth = iosAuth();
  const { browser, returned } = await signIn(auth);
  const first = await exchange(auth, returned);

  const refreshed = await refresh(auth, first.refresh_token);
  assert.equal(refreshed.status, HOSTED_HTTP_STATUS.OK);
  const second = decodeTokens(await refreshed.json());
  assert.notEqual(second.access_token, first.access_token);
  const named = decodeUserInfo(await (await userInfo(auth, second.access_token)).json());
  assert.equal(named.sub, await signedInUserId(auth, browser));

  assert.equal(
    (await revoke(auth, second.access_token, "access_token")).status,
    HOSTED_HTTP_STATUS.OK,
  );
  assert.equal((await userInfo(auth, second.access_token)).status, HOSTED_HTTP_STATUS.UNAUTHORIZED);

  assert.equal(
    (await revoke(auth, second.refresh_token, "refresh_token")).status,
    HOSTED_HTTP_STATUS.OK,
  );
  assert.notEqual((await refresh(auth, second.refresh_token)).status, HOSTED_HTTP_STATUS.OK);
});

test("a rotated token sent again past the minute signs out only its own sign-in, and the account's other phone stays signed in", async () => {
  const auth = iosAuth();
  const phone = await exchange(auth, (await signIn(auth)).returned);
  const tablet = await exchange(auth, (await signIn(auth)).returned);

  const rotated = await refresh(auth, phone.refresh_token);
  assert.equal(rotated.status, HOSTED_HTTP_STATUS.OK);
  const kept = decodeTokens(await rotated.json());

  vi.setSystemTime(new Date(NOW.getTime() + 5 * 60_000));
  assert.notEqual((await refresh(auth, phone.refresh_token)).status, HOSTED_HTTP_STATUS.OK);

  assert.notEqual((await refresh(auth, kept.refresh_token)).status, HOSTED_HTTP_STATUS.OK);
  assert.equal((await refresh(auth, tablet.refresh_token)).status, HOSTED_HTTP_STATUS.OK);
});

test("a return address the client did not register, another host on the same path or the loopback the Mac returns to, is refused on the provider's own error page rather than redirected to", async () => {
  const auth = iosAuth();

  for (const asked of [
    "https://evil.example/ios/oauth/callback",
    "http://127.0.0.1:54698/callback",
  ]) {
    const refused = location(await authorize(auth, asked));
    assert.equal(`${refused.origin}${refused.pathname}`, ERROR_PAGE, asked);
    assert.equal(refused.searchParams.get("error"), "invalid_redirect", asked);
  }
});
