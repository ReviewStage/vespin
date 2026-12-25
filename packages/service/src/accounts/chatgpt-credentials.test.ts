import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { type KeyRing, parseKeyRing } from "@repo/database/models/provider-key-seal";
import { listProviderKeyRows, saveProviderKey } from "@repo/database/models/provider-key-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { HTTP_STATUS, type JsonValue, jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { DateTime, Effect, Redacted, Result, Schema } from "effect";
import { TestClock } from "effect/testing";
import {
  CHATGPT_ACCESS,
  CHATGPT_OAUTH,
  type ChatGptAccess,
  CODEX_DEVICE_OAUTH,
  refreshChatGptAccess,
  removeChatGptCredentials,
  sealCodexDeviceCredentials,
} from "./chatgpt-credentials.js";

const KEK = `1:${Buffer.alloc(32, 5).toString("base64")}`;

function ring(): KeyRing {
  const parsed = parseKeyRing(Redacted.make(KEK));

  if (Result.isFailure(parsed)) return assert.fail(`not a ring: ${parsed.failure}`);

  return parsed.success;
}

const REVOCATION_URL = "https://auth.openai.com/oauth/revoke";

const RenewalBodySchema = Schema.Struct({
  grant_type: Schema.String,
  client_id: Schema.String,
  refresh_token: Schema.String,
});

interface FakeServerState {
  revocationStatus: number;
  tokenStatus: number | undefined;
  tokenRejection: { readonly status: number; readonly body: JsonValue } | undefined;
  revocationEndpoint: string;
}

function fakeAuthorizationServer(initialRefresh: string) {
  let current = initialRefresh;
  let issued = 0;

  const state: FakeServerState = {
    revocationStatus: HTTP_STATUS.OK,
    tokenStatus: undefined,
    tokenRejection: undefined,
    revocationEndpoint: REVOCATION_URL,
  };

  const http = recordingHttpClient(async (request) => {
    if (request.url === CHATGPT_OAUTH.DISCOVERY_URL) {
      return jsonResponse({
        issuer: "https://auth.openai.com",
        revocation_endpoint: state.revocationEndpoint,
      });
    }

    if (request.url !== CODEX_DEVICE_OAUTH.TOKEN_URL) {
      return new Response(null, { status: state.revocationStatus });
    }

    if (state.tokenStatus !== undefined) return jsonResponse({}, state.tokenStatus);

    if (state.tokenRejection !== undefined) {
      return jsonResponse(state.tokenRejection.body, state.tokenRejection.status);
    }

    const body: unknown = JSON.parse(await new Response(request.init.body).text());
    const asked = Schema.decodeUnknownSync(RenewalBodySchema)(body);
    assert.equal(asked.grant_type, "refresh_token");
    assert.equal(asked.client_id, CODEX_DEVICE_OAUTH.CLIENT_ID);

    if (asked.refresh_token !== current) {
      return jsonResponse({ error: "refresh_token_reused" }, HTTP_STATUS.BAD_REQUEST);
    }

    issued += 1;
    current = `refresh-${issued}`;

    return jsonResponse({
      access_token: `access-${issued}`,
      refresh_token: current,
      expires_in: 3600,
      token_type: "Bearer",
    });
  });

  return { http, state, current: () => current };
}

const openAccounts = Effect.gen(function* () {
  const db = yield* Database;
  const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

  for (const id of [owner, other]) {
    yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
  }

  return {
    owner,
    other,
    ownerWorkspace: yield* openWorkspace(owner),
    otherWorkspace: yield* openWorkspace(other),
  };
});

const signIn = (userId: string, workspaceId: string, overrides: { refreshToken?: string } = {}) =>
  Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const accessExpiresAt = new Date(now.getTime() + 3_600_000);

    const { sealed, hint } = sealCodexDeviceCredentials(ring(), userId, {
      accessToken: "access-0",
      refreshToken: overrides.refreshToken ?? "refresh-0",
      idToken: "id-token-0",
      accountId: "chatgpt-subject",
      chatgptAccountId: undefined,
      accessExpiresAt,
    });

    yield* saveProviderKey({
      userId,
      workspaceId,
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
      sealed,
      hint,
      fastAccess: null,
      now,
      accessExpiresAt,
    });
  });

const tokenOf = (access: ChatGptAccess) =>
  access.outcome === CHATGPT_ACCESS.READY ? Redacted.value(access.accessToken) : access.outcome;

const rowOf = (userId: string, workspaceId: string) =>
  Effect.map(
    listProviderKeyRows(userId, workspaceId, PROVIDER_KEY_KIND.CHATGPT_OAUTH),
    (rows) => rows[0],
  );

it.layer(getTestDB())("a ChatGPT plan's renewal and revocation", (it) => {
  it.effect("a renewal reads and writes the caller's own plan alone", () => {
    const server = fakeAuthorizationServer("refresh-0");

    return Effect.gen(function* () {
      const { owner, other, ownerWorkspace, otherWorkspace } = yield* openAccounts;
      yield* signIn(owner, ownerWorkspace);
      yield* TestClock.adjust("2 hours");

      assert.equal(
        tokenOf(yield* refreshChatGptAccess(other, otherWorkspace, ring())),
        CHATGPT_ACCESS.NONE,
      );
      assert.equal(server.current(), "refresh-0");
      assert.equal(tokenOf(yield* refreshChatGptAccess(owner, ownerWorkspace, ring())), "access-1");
      assert.equal(yield* rowOf(other, otherWorkspace), undefined);
    }).pipe(Effect.provide(server.http.layer));
  });

  it.effect.each([
    {
      placement: "nested in an error envelope",
      status: HTTP_STATUS.BAD_REQUEST,
      body: {
        error: { code: "refresh_token_expired", message: "Could not validate your refresh token." },
      },
    },
    {
      placement: "at the top level, beside a generic error",
      status: HTTP_STATUS.BAD_REQUEST,
      body: { error: "invalid_request", code: "refresh_token_reused" },
    },
    {
      placement: "at the top level, beside an error envelope with no code",
      status: HTTP_STATUS.BAD_REQUEST,
      body: {
        error: { message: "Could not validate your refresh token." },
        code: "refresh_token_expired",
      },
    },
    { placement: "absent from a 401", status: HTTP_STATUS.UNAUTHORIZED, body: {} },
  ])("a dead refresh token whose code is $placement signs the plan out", ({ status, body }) => {
    const server = fakeAuthorizationServer("refresh-0");

    return Effect.gen(function* () {
      const { owner, ownerWorkspace } = yield* openAccounts;
      yield* signIn(owner, ownerWorkspace);
      yield* TestClock.adjust("2 hours");
      server.state.tokenRejection = { status, body };

      assert.equal(
        tokenOf(yield* refreshChatGptAccess(owner, ownerWorkspace, ring())),
        CHATGPT_ACCESS.SIGNED_OUT,
      );
      assert.equal((yield* rowOf(owner, ownerWorkspace))?.status, PROVIDER_KEY_STATUS.INVALID);
    }).pipe(Effect.provide(server.http.layer));
  });

  it.effect(
    "a revocation endpoint off OpenAI's own server is sent no refresh token, and the removal is answered unconfirmed",
    () => {
      const server = fakeAuthorizationServer("refresh-0");

      return Effect.gen(function* () {
        const { owner, ownerWorkspace } = yield* openAccounts;
        yield* signIn(owner, ownerWorkspace);
        server.state.revocationEndpoint = "https://attacker.test/revoke";

        assert.equal(yield* removeChatGptCredentials(owner, ownerWorkspace, ring()), false);
        assert.ok(
          server.http.requests.every(
            (request) => new URL(request.url).origin !== "https://attacker.test",
          ),
        );
        assert.equal(yield* rowOf(owner, ownerWorkspace), undefined);
      }).pipe(Effect.provide(server.http.layer));
    },
  );
});
