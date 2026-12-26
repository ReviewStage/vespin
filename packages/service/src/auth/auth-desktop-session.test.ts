import assert from "node:assert/strict";
import { electron } from "@better-auth/electron";
import { oauthProvider } from "@better-auth/oauth-provider";
import { DESKTOP_SESSION_CLIENT_ID } from "@repo/features/desktop-session-wire";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin, bearer, jwt } from "better-auth/plugins";
import { Schema } from "effect";
import { afterEach, beforeEach, test, vi } from "vitest";
import {
  fakeGitHub,
  GITHUB_TOKEN,
  location,
  navigate,
  PKCE,
  post,
  SERVICE_URL,
  socialSignIn,
} from "../testing/github-sign-in.js";
import {
  ACCOUNT_TOKEN_STORAGE,
  ADMIN_OPTIONS,
  DESKTOP_SESSION,
  DISABLED_AUTH_PATHS,
  denyOAuthClientPrivileges,
  JWT_KEY_STORAGE,
  SESSION_BEARER,
} from "./auth-policy.js";
import { DESKTOP_OAUTH_CLIENT, oauthClientRecord } from "./oauth-clients.js";
import { supportAccess } from "./support-access.js";

const LOOPBACK = "http://127.0.0.1:54698/callback";

const NOW = new Date("2026-10-14T12:00:00.000Z");

const decodeTokens = Schema.decodeUnknownSync(Schema.Struct({ access_token: Schema.String }));

const decodeKept = Schema.decodeUnknownSync(
  Schema.Struct({
    account: Schema.Array(Schema.Struct({ accessToken: Schema.String })),
    jwks: Schema.NonEmptyArray(Schema.Struct({ privateKey: Schema.String })),
    oauthClient: Schema.Array(Schema.Struct({ clientId: Schema.String })),
  }),
);

const decodeTransfer = Schema.decodeUnknownSync(
  Schema.Struct({ electron_authorization_code: Schema.String }),
);

const decodeExchanged = Schema.decodeUnknownSync(
  Schema.Struct({ token: Schema.String, user: Schema.Struct({ email: Schema.String }) }),
);

const decodeSession = Schema.decodeUnknownSync(
  Schema.NullOr(
    Schema.Struct({ user: Schema.Struct({ id: Schema.String, email: Schema.String }) }),
  ),
);

function desktopTables() {
  return {
    user: [],
    session: [],
    account: [],
    verification: [],
    jwks: [],
    oauthClient: [oauthClientRecord(DESKTOP_OAUTH_CLIENT, NOW)],
    oauthAccessToken: [],
    oauthRefreshToken: [],
    oauthConsent: [],
    oauthClientResource: [],
    oauthResource: [],
  };
}

function desktopAuth(tables = desktopTables()) {
  return betterAuth({
    appName: "Vespin",
    baseURL: SERVICE_URL,
    secret: "desktop-session-test-secret-of-enough-length",
    database: memoryAdapter(tables),
    account: ACCOUNT_TOKEN_STORAGE,
    disabledPaths: [...DISABLED_AUTH_PATHS],
    socialProviders: {
      github: { clientId: "luke-github", clientSecret: "github-secret", scope: ["read:user"] },
    },
    plugins: [
      jwt(JWT_KEY_STORAGE),
      oauthProvider({
        loginPage: "/sign-in.html",
        consentPage: "/consent.html",
        allowDynamicClientRegistration: false,
        clientPrivileges: denyOAuthClientPrivileges,
        cachedTrustedClients: new Set([DESKTOP_OAUTH_CLIENT.id]),
      }),
      electron(DESKTOP_SESSION),
      bearer(SESSION_BEARER),
      admin(ADMIN_OPTIONS),
      supportAccess(),
    ],
  });
}

type Auth = ReturnType<typeof desktopAuth>;

async function desktopSignsIn(auth: Auth): Promise<{ browser: string; accessToken: string }> {
  const authorizeQuery = new URLSearchParams({
    response_type: "code",
    client_id: DESKTOP_OAUTH_CLIENT.id,
    redirect_uri: LOOPBACK,
    scope: "openid profile email offline_access",
    state: "oauth-state",
    code_challenge: PKCE.challenge,
    code_challenge_method: "S256",
  });

  const loginPage = location(
    await navigate(auth, `${SERVICE_URL}/api/auth/oauth2/authorize?${authorizeQuery}`),
  );

  const { browser, next: landed } = await socialSignIn(auth, loginPage);
  let next = landed;

  for (let hop = 0; next.origin === SERVICE_URL && hop < 3; hop += 1) {
    next = location(await navigate(auth, next, browser));
  }

  assert.equal(`${next.origin}${next.pathname}`, LOOPBACK);

  const tokens = await auth.handler(
    new Request(`${SERVICE_URL}/api/auth/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: next.searchParams.get("code") ?? "",
        redirect_uri: LOOPBACK,
        client_id: DESKTOP_OAUTH_CLIENT.id,
        code_verifier: PKCE.verifier,
      }),
    }),
  );

  return { browser, accessToken: decodeTokens(await tokens.json()).access_token };
}

async function transfer(auth: Auth, browser: string, state: string): Promise<string> {
  const query = new URLSearchParams({
    client_id: DESKTOP_SESSION_CLIENT_ID,
    state,
    code_challenge: PKCE.challenge,
  });

  const answered = await post(
    auth,
    `/electron/transfer-user?${query}`,
    {},
    { origin: SERVICE_URL, cookie: browser },
  );

  assert.equal(answered.status, 200);

  return decodeTransfer(await answered.json()).electron_authorization_code;
}

function exchange(auth: Auth, token: string, state: string, verifier: string): Promise<Response> {
  return post(auth, "/electron/token", { token, state, code_verifier: verifier });
}

async function sessionFor(auth: Auth, headers: Readonly<Record<string, string>>) {
  const answered = await auth.handler(
    new Request(`${SERVICE_URL}/api/auth/get-session`, { headers }),
  );

  return decodeSession(await answered.json());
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

test("a code is spent once, and only with the verifier and state the Mac drew", async () => {
  const auth = desktopAuth();
  const { browser } = await desktopSignsIn(auth);

  const wrongVerifier = await transfer(auth, browser, "state-a");
  assert.equal((await exchange(auth, wrongVerifier, "state-a", "not-the-verifier")).status, 400);

  const wrongState = await transfer(auth, browser, "state-b");
  assert.equal((await exchange(auth, wrongState, "state-other", PKCE.verifier)).status, 400);

  const code = await transfer(auth, browser, "state-c");
  assert.equal((await exchange(auth, code, "state-c", PKCE.verifier)).status, 200);
  assert.equal((await exchange(auth, code, "state-c", PKCE.verifier)).status, 404);
});

test("a member whose expired sessions outnumber the adapter's page still exchanges a live browser's code", async () => {
  const auth = desktopAuth();
  vi.setSystemTime(new Date(NOW.getTime() - 30 * 24 * 60 * 60 * 1000));
  await desktopSignsIn(auth);

  const context = await auth.$context;
  const [member] = await context.internalAdapter.listUsers(1);
  assert.ok(member);

  for (let session = 0; session < 120; session += 1) {
    await context.internalAdapter.createSession(member.id);
  }

  vi.setSystemTime(NOW);
  const { browser } = await desktopSignsIn(auth);
  const code = await transfer(auth, browser, "crowded-state");

  assert.equal((await exchange(auth, code, "crowded-state", PKCE.verifier)).status, 200);
});

test("a bare session token is not a bearer token: only the signed one counts", async () => {
  const auth = desktopAuth();
  const { browser } = await desktopSignsIn(auth);
  const code = await transfer(auth, browser, "session-state");

  const bare = decodeExchanged(
    await (await exchange(auth, code, "session-state", PKCE.verifier)).json(),
  ).token;

  assert.equal(await sessionFor(auth, { authorization: `Bearer ${bare}` }), null);
});

test("no browser session, no transfer; and the plugin's own sign-in start is not served", async () => {
  const auth = desktopAuth();

  const query = new URLSearchParams({
    client_id: DESKTOP_SESSION_CLIENT_ID,
    state: "session-state",
    code_challenge: PKCE.challenge,
  });

  const anonymous = await post(
    auth,
    `/electron/transfer-user?${query}`,
    {},
    { origin: SERVICE_URL },
  );

  assert.equal(anonymous.status, 401);

  const proxied = await navigate(
    auth,
    `${SERVICE_URL}/api/auth/electron/init-oauth-proxy?provider=github&${query}`,
  );

  assert.equal(proxied.status, 404);
});

test("a member's GitHub token and the signing key are kept encrypted, and a signed-in member registers no OAuth client", async () => {
  const tables = desktopTables();
  const auth = desktopAuth(tables);
  const { browser } = await desktopSignsIn(auth);

  const created = await auth.handler(
    new Request(`${SERVICE_URL}/api/auth/oauth2/create-client`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: SERVICE_URL, cookie: browser },
      body: JSON.stringify({ client_name: "Intruder", redirect_uris: [LOOPBACK] }),
    }),
  );

  assert.equal(created.status, 401);

  const kept = decodeKept(tables);

  assert.deepEqual(
    kept.oauthClient.map((client) => client.clientId),
    [DESKTOP_OAUTH_CLIENT.id],
  );
  assert.equal(kept.account.length, 1);
  assert.equal(JSON.stringify(kept.account).includes(GITHUB_TOKEN), false);
  assert.equal(
    kept.jwks.some((key) => key.privateKey.includes('"d"')),
    false,
  );
});
