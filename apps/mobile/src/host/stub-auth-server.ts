import { AUTH_SESSION_END, type AuthSession } from "@repo/credentials";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { LIVE_POLL, LIVE_POLL_URL } from "@repo/features/live-wire";
import type { WireRecord } from "@repo/wire";

export const STUB_ACCOUNT = {
  sub: "stub-account",
  email: "ada@example.com",
  name: "Ada Lovelace",
  picture: "https://avatars.githubusercontent.com/u/583231?v=4",
} as const;

const STUB_WORKSPACES = [
  {
    id: "stub-workspace-own",
    name: "Ada's workspace",
    slug: "ada",
    own: true,
    personal: true,
    role: "owner",
    memberCount: 1,
    photoVersion: null,
    ownerImage: null,
  },
  {
    id: "stub-workspace-team",
    name: "Analytical Engines",
    slug: "engines",
    own: false,
    personal: false,
    role: "member",
    memberCount: 4,
    photoVersion: null,
    ownerImage: null,
  },
] as const;

const STUB_PATH = {
  TOKEN: "/api/auth/oauth2/token",
  USER_INFO: "/api/auth/oauth2/userinfo",
  REVOKE: "/api/auth/oauth2/revoke",
} as const;

const STUB_CODE = "stub-code";

function json(body: WireRecord): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function polledPart(name: string, rows: readonly unknown[], unchanged: boolean) {
  return {
    capability: name,
    queryFingerprint: name,
    expiresAt: 4_000_000_000_000,
    digest: "1",
    ...(unchanged ? undefined : { rows: JSON.stringify(rows) }),
  };
}

function workspacesAnswer(unchanged: boolean): Response {
  return json({
    url: LIVE_POLL_URL,
    queries: {
      workspaces: polledPart("workspaces", STUB_WORKSPACES, unchanged),
      installations: polledPart("installations", [], unchanged),
      experiments: polledPart("experiments", [], unchanged),
    },
  });
}

function managerThreadsAnswer(unchanged: boolean): Response {
  return json({
    url: LIVE_POLL_URL,
    queries: {
      threads: polledPart("threads", [], unchanged),
      messages: polledPart("messages", [], unchanged),
    },
  });
}

export const stubAuthFetch: typeof globalThis.fetch = (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);

  switch (url.pathname) {
    case STUB_PATH.TOKEN:
      return Promise.resolve(
        json({ access_token: "stub-access", refresh_token: "stub-refresh", token_type: "Bearer" }),
      );
    case STUB_PATH.USER_INFO:
      return Promise.resolve(json(STUB_ACCOUNT));
    case STUB_PATH.REVOKE:
      return Promise.resolve(json({}));
    case HOSTED_SERVICE_PATH.LIVE_WORKSPACES:
      return Promise.resolve(workspacesAnswer(url.searchParams.has(LIVE_POLL.AFTER)));
    case HOSTED_SERVICE_PATH.LIVE_MANAGER_THREADS:
      return Promise.resolve(managerThreadsAnswer(url.searchParams.has(LIVE_POLL.AFTER)));
    default:
      return Promise.resolve(new Response(null, { status: 404 }));
  }
};

export const stubAuthSession: AuthSession = {
  open: (page, callbackUrl) => {
    const callback = new URL(callbackUrl);
    callback.searchParams.set("code", STUB_CODE);
    callback.searchParams.set("state", new URL(page).searchParams.get("state") ?? "");

    return Promise.resolve({ end: AUTH_SESSION_END.REDIRECTED, url: callback.href });
  },
  dismiss: () => undefined,
};

export type StubAnswer = (request: Request) => Promise<Response> | undefined;

export function standStubAuthServer(first?: StubAnswer): void {
  globalThis.fetch =
    first === undefined
      ? stubAuthFetch
      : (input, init) => first(new Request(input, init)) ?? stubAuthFetch(input, init);
}
