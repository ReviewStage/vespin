/**
 * custom-mcp-servers.ts -- a member's own MCP servers: list them, add one once it answered with its tools, remove one, and sign in to an OAuth one.
 *
 * An add is refused before anything is sent where the Custom MCP servers
 * experiment is on in none of the member's workspaces, the member already
 * keeps a server of its name or as many as one may, or its address is no
 * public https host (`public-fetch.ts`). A server that signs in with a
 * header, or none, is then connected to once, over that same fetch, and
 * its tools listed: a server that refuses the credential, cannot be
 * reached, or answers as no MCP server is not saved, and the answer says
 * which. Only then is the row written, its credential sealed under its own
 * id, and the tools it listed kept beside it. A header's value goes nowhere
 * but its seal and the server.
 *
 * A server that signs in with OAuth cannot list its tools before the
 * member signs in, so its add begins the sign-in instead
 * (`custom-mcp-oauth.ts`): it is saved waiting on it, no agent handed it,
 * and the answer carries the address the member's browser opens. The
 * callback (`custom-mcp-app.ts`) trades the code the browser brings back
 * for the grant, lists the server's tools with it, and only then connects
 * the server. A sign-in stands fifteen minutes and settles once.
 */

import { randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  addCustomMcpServer as addServerRow,
  beginCustomMcpSignIn,
  completeCustomMcpSignIn,
  endCustomMcpSignIn,
  type ListedCustomMcpServer,
  listCustomMcpServers,
  readCustomMcpServer,
  readCustomMcpSignIn,
  removeCustomMcpServer,
} from "@repo/database/models/custom-mcp-server-store";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import { experimentOnInAnyWorkspaceOf } from "@repo/database/models/workspace-experiment-store";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import {
  CUSTOM_MCP_ADD_FAILURE,
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_BOUNDS,
  CUSTOM_MCP_CALLBACK_QUERY,
  CUSTOM_MCP_STATUS,
  type CustomMcpAddAnswer,
  type CustomMcpAddFailure,
  type CustomMcpAddRequest,
  type CustomMcpServersAnswer,
  type CustomMcpSignInAnswer,
} from "@repo/features/custom-mcp-wire";
import {
  INTEGRATION_LANDING_STATUS,
  type IntegrationLandingStatus,
} from "@repo/features/integration-wire";
import { EXPERIMENT } from "@repo/settings";
import { DateTime, Duration, Effect, Option, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { mintIntegrationState } from "../integrations/integrations-app.js";
import {
  bearerCredential,
  listMcpToolSchemas,
  MCP_TOOLS_FAILURE,
  type McpCredential,
  type McpToolSchema,
  type McpToolsFailureReason,
} from "../integrations/mcp-tools.js";
import {
  type CustomMcpHeaderCredential,
  type CustomMcpOAuthCredential,
  openCredential,
  sealCredential,
} from "./custom-mcp-credential.js";
import { beginSignIn, completeSignIn } from "./custom-mcp-oauth.js";
import { resolvesPublicly } from "./public-fetch.js";

type CustomMcpHeaderAdd = Extract<CustomMcpAddRequest, { auth: typeof CUSTOM_MCP_AUTH.HEADER }>;

type CustomMcpOAuthAdd = Extract<CustomMcpAddRequest, { auth: typeof CUSTOM_MCP_AUTH.OAUTH }>;

/** How long a sign-in waits on the browser before its callback is refused. */
const SIGN_IN_WINDOW = Duration.minutes(15);

const decodeTools = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));

/** The most a server's tool listing may weigh as it is kept, in characters of JSON. */
const MAX_TOOLS_CHARS = 512 * 1024;

/** Whether a listing can be kept: within its bound, and with no NUL, which Postgres' JSON refuses. */
export function keepableTools(tools: readonly McpToolSchema[]): boolean {
  const written = JSON.stringify(tools);

  return written.length <= MAX_TOOLS_CHARS && !written.includes("\\u0000");
}

/** Why a listing failed, as the add answers it. */
const LISTING_FAILURE: Readonly<Record<McpToolsFailureReason, CustomMcpAddFailure>> = {
  [MCP_TOOLS_FAILURE.REFUSED]: CUSTOM_MCP_ADD_FAILURE.REFUSED,
  [MCP_TOOLS_FAILURE.UNREACHABLE]: CUSTOM_MCP_ADD_FAILURE.UNREACHABLE,
  [MCP_TOOLS_FAILURE.REJECTED]: CUSTOM_MCP_ADD_FAILURE.NOT_MCP,
  [MCP_TOOLS_FAILURE.UNREADABLE]: CUSTOM_MCP_ADD_FAILURE.NOT_MCP,
};

function failed(reason: CustomMcpAddFailure): CustomMcpAddAnswer {
  return { added: false, reason };
}

function wireServer(row: ListedCustomMcpServer) {
  return {
    name: row.name,
    url: row.url,
    auth: row.auth,
    status: row.status,
    tools: Option.match(decodeTools(row.tools), {
      onNone: () => 0,
      onSome: (tools) => tools.length,
    }),
    createdAt: row.createdAt.getTime(),
  };
}

function headerOf(request: CustomMcpHeaderAdd): CustomMcpHeaderCredential {
  return {
    kind: CUSTOM_MCP_AUTH.HEADER,
    header: request.headerName.toLowerCase(),
    value: request.headerValue,
  };
}

/** The credential a header server signs in with, as the MCP client sends it; none for an open server. */
function headerCredential(header: CustomMcpHeaderCredential | undefined): McpCredential {
  return header === undefined
    ? undefined
    : { header: header.header, value: header.value, secret: header.value };
}

/** Where the member's browser begins the sign-in that carries this state: the begin step on the host the sign-in began on. */
function beginUrlOf(serviceUrl: string, state: string): string {
  const url = new URL(HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_BEGIN, serviceUrl);
  url.searchParams.set(CUSTOM_MCP_CALLBACK_QUERY.STATE, state);

  return url.href;
}

/** Where a member's server's authorization server returns the browser: the callback on the host the sign-in began on. */
function callbackUrlOf(serviceUrl: string): string {
  return new URL(HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_CONNECTED, serviceUrl).href;
}

function oauthOf(request: CustomMcpOAuthAdd, serviceUrl: string): CustomMcpOAuthCredential {
  const { client } = request;

  return {
    kind: CUSTOM_MCP_AUTH.OAUTH,
    redirectUrl: callbackUrlOf(serviceUrl),
    pastedClient: client !== undefined,
    ...(client === undefined
      ? undefined
      : {
          client: {
            client_id: client.id,
            ...(client.secret === undefined ? undefined : { client_secret: client.secret }),
          },
        }),
  };
}

const serversAnswer = Effect.fn("web/customMcpServersAnswer")(function* (
  userId: string,
): Effect.fn.Return<CustomMcpServersAnswer, HostedRefusal, DatabaseServices> {
  const rows = yield* hostedStoreOrUnavailable(listCustomMcpServers(userId));

  return { servers: rows.map(wireServer) };
});

/** The member's servers in name order. */
export const listCustomMcpServersAnswer = serversAnswer;

/** Why an add sends nothing at all, where it would not: the experiment, the name, the count, and the address. */
const refusedBeforeSending = Effect.fn("web/customMcpRefusedBeforeSending")(function* (
  userId: string,
  request: CustomMcpAddRequest,
): Effect.fn.Return<CustomMcpAddFailure | undefined, HostedRefusal, DatabaseServices> {
  const on = yield* hostedStoreOrUnavailable(
    experimentOnInAnyWorkspaceOf(userId, EXPERIMENT.CUSTOM_MCP_SERVERS),
  );

  if (!on) return CUSTOM_MCP_ADD_FAILURE.EXPERIMENT_OFF;
  const standing = yield* hostedStoreOrUnavailable(listCustomMcpServers(userId));

  const named = standing.find((each) => each.name === request.name);

  // Note that a draft an agent left under the name is the server the member now adds, which replaces it.
  if (named !== undefined && named.status !== CUSTOM_MCP_STATUS.DRAFT) {
    return CUSTOM_MCP_ADD_FAILURE.NAME_TAKEN;
  }

  // Note that drafts count apart, so an agent's drafts never take the slots of the servers a member adds.
  const servers = standing.filter((each) => each.status !== CUSTOM_MCP_STATUS.DRAFT);

  if (named === undefined && servers.length >= CUSTOM_MCP_BOUNDS.MAX_SERVERS) {
    return CUSTOM_MCP_ADD_FAILURE.TOO_MANY;
  }

  return (yield* resolvesPublicly(request.url))
    ? undefined
    : CUSTOM_MCP_ADD_FAILURE.BLOCKED_ADDRESS;
});

/** The answer to an add once its row was written, or the name taken since its check, by another of the member's adds. */
const addedAnswer = Effect.fn("web/customMcpAddedAnswer")(function* (
  userId: string,
  added: boolean,
  signInUrl?: string,
): Effect.fn.Return<CustomMcpAddAnswer, HostedRefusal, DatabaseServices> {
  if (!added) return failed(CUSTOM_MCP_ADD_FAILURE.NAME_TAKEN);
  const { servers } = yield* serversAnswer(userId);

  return signInUrl === undefined ? { added: true, servers } : { added: true, servers, signInUrl };
});

/** A header server, or an open one, saved once it listed its tools. */
const addListedServer = Effect.fn("web/addListedCustomMcpServer")(function* (
  ring: KeyRing,
  userId: string,
  request: Exclude<CustomMcpAddRequest, CustomMcpOAuthAdd>,
): Effect.fn.Return<CustomMcpAddAnswer, HostedRefusal, DatabaseServices | HttpClient.HttpClient> {
  const header = request.auth === CUSTOM_MCP_AUTH.HEADER ? headerOf(request) : undefined;
  const listed = yield* Effect.result(listMcpToolSchemas(request.url, headerCredential(header)));

  if (Result.isFailure(listed)) return failed(LISTING_FAILURE[listed.failure.reason]);

  if (!keepableTools(listed.success)) return failed(CUSTOM_MCP_ADD_FAILURE.NOT_MCP);
  const id = randomUUID();

  const added = yield* hostedStoreOrUnavailable(
    addServerRow({
      id,
      userId,
      name: request.name,
      url: request.url,
      auth: request.auth,
      status: CUSTOM_MCP_STATUS.CONNECTED,
      sealed:
        header === undefined ? undefined : sealCredential(ring, { userId, serverId: id }, header),
      tools: listed.success,
      at: yield* DateTime.nowAsDate,
    }),
  );

  return yield* addedAnswer(userId, added);
});

/** An OAuth server saved waiting on its first sign-in, which the answer's address begins. */
const addOAuthServer = Effect.fn("web/addOAuthCustomMcpServer")(function* (
  ring: KeyRing,
  userId: string,
  request: CustomMcpOAuthAdd,
  serviceUrl: string,
): Effect.fn.Return<CustomMcpAddAnswer, HostedRefusal, DatabaseServices> {
  const state = mintIntegrationState();
  const begun = yield* beginSignIn(oauthOf(request, serviceUrl), request.url, state);

  if (Result.isFailure(begun)) return failed(begun.failure);
  const id = randomUUID();

  const added = yield* hostedStoreOrUnavailable(
    addServerRow({
      id,
      userId,
      name: request.name,
      url: request.url,
      auth: request.auth,
      status: CUSTOM_MCP_STATUS.SIGN_IN,
      sealed: sealCredential(ring, { userId, serverId: id }, begun.success.credential),
      tools: [],
      at: yield* DateTime.nowAsDate,
      state,
    }),
  );

  return yield* addedAnswer(userId, added, beginUrlOf(serviceUrl, state));
});

/**
 * The member's server added once it listed its tools, or for OAuth once its
 * sign-in began, or why it was not. Its requests go out on the HTTP client
 * and the fetch it is handed, which the procedure makes the public fetch's
 * (`public-fetch.ts`); `serviceUrl` is the address the request reached,
 * whose host the sign-in returns the browser to.
 */
export const addCustomMcpServer = Effect.fn("web/addCustomMcpServer")(function* (
  ring: KeyRing,
  userId: string,
  request: CustomMcpAddRequest,
  serviceUrl: string,
): Effect.fn.Return<CustomMcpAddAnswer, HostedRefusal, DatabaseServices | HttpClient.HttpClient> {
  const refusal = yield* refusedBeforeSending(userId, request);

  if (refusal !== undefined) return failed(refusal);

  return request.auth === CUSTOM_MCP_AUTH.OAUTH
    ? yield* addOAuthServer(ring, userId, request, serviceUrl)
    : yield* addListedServer(ring, userId, request);
});

/**
 * An OAuth sign-in begun again on the member's server of that name: one
 * waiting on its first, or one whose grant expired, never one connected. The client it
 * registered stands where the sign-in returns the browser to the same
 * callback, and is registered again where not.
 */
export const signInCustomMcpServer = Effect.fn("web/signInCustomMcpServer")(function* (
  ring: KeyRing,
  userId: string,
  name: string,
  serviceUrl: string,
): Effect.fn.Return<CustomMcpSignInAnswer, HostedRefusal, DatabaseServices> {
  const row = yield* hostedStoreOrUnavailable(readCustomMcpServer(userId, name));

  // Note that a connected server is never signed in to again: its grant stands, and a sign-in begun would put it aside.
  if (
    row?.auth !== CUSTOM_MCP_AUTH.OAUTH ||
    row.sealed === undefined ||
    row.status === CUSTOM_MCP_STATUS.CONNECTED
  ) {
    return { started: false, reason: CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN };
  }

  const opened = openCredential(ring, { userId, serverId: row.id }, row.sealed);

  if (Option.isNone(opened) || opened.value.kind !== CUSTOM_MCP_AUTH.OAUTH) {
    return { started: false, reason: CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN };
  }

  const standing = opened.value;
  const redirectUrl = callbackUrlOf(serviceUrl);
  const { client: _registered, ...unregistered } = standing;

  const credential =
    standing.redirectUrl === redirectUrl || standing.pastedClient
      ? { ...standing, redirectUrl }
      : { ...unregistered, redirectUrl };

  const state = mintIntegrationState();
  const begun = yield* beginSignIn(credential, row.url, state);

  if (Result.isFailure(begun)) return { started: false, reason: begun.failure };
  const sealed = sealCredential(ring, { userId, serverId: row.id }, begun.success.credential);
  const at = yield* DateTime.nowAsDate;

  const begunOnRow = yield* hostedStoreOrUnavailable(
    beginCustomMcpSignIn(userId, row.id, { state, sealed, at }),
  );

  // Note that a server removed, or connected, since it was read keeps no sign-in, so none is opened.
  return begunOnRow
    ? { started: true, signInUrl: beginUrlOf(serviceUrl, state) }
    : { started: false, reason: CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN };
});

/** Where the begin step sends the member's browser. */
export const CUSTOM_MCP_BEGIN_TO = {
  /** On to the server's authorization server. */
  AUTHORIZATION: "authorization",
  /** Through the sign-in page first, and back. */
  SIGN_IN: "sign-in",
  /** To the landing, with why the sign-in goes no further. */
  LANDING: "landing",
} as const;

export type CustomMcpBeginTarget =
  | { readonly to: typeof CUSTOM_MCP_BEGIN_TO.AUTHORIZATION; readonly url: string }
  | { readonly to: typeof CUSTOM_MCP_BEGIN_TO.SIGN_IN }
  | {
      readonly to: typeof CUSTOM_MCP_BEGIN_TO.LANDING;
      readonly status: IntegrationLandingStatus;
    };

/** Whether a sign-in issued at `issuedAt` still waits on the browser at `now`. */
function signInStands(issuedAt: Date | undefined, now: Date): boolean {
  return (
    issuedAt !== undefined &&
    now.getTime() - issuedAt.getTime() <= Duration.toMillis(SIGN_IN_WINDOW)
  );
}

/**
 * Where the begin step sends the browser that opened the sign-in carrying
 * this state: on to the server's authorization server where the browser is
 * signed in to us as the member who began it, through the sign-in page
 * where it is signed in to none, and to a landing where the sign-in no
 * longer stands or the browser is another member's.
 */
export const customMcpBeginTarget = Effect.fn("web/customMcpBeginTarget")(function* (
  ring: KeyRing,
  state: string | null,
  browserAccount: string | undefined,
): Effect.fn.Return<CustomMcpBeginTarget, HostedRefusal, DatabaseServices> {
  const expired = {
    to: CUSTOM_MCP_BEGIN_TO.LANDING,
    status: INTEGRATION_LANDING_STATUS.EXPIRED,
  } as const;

  if (state === null) return expired;
  const row = yield* hostedStoreOrUnavailable(readCustomMcpSignIn(state));

  if (row?.sealed === undefined || !signInStands(row.stateIssuedAt, yield* DateTime.nowAsDate)) {
    return expired;
  }

  if (browserAccount === undefined) return { to: CUSTOM_MCP_BEGIN_TO.SIGN_IN };

  if (browserAccount !== row.userId) {
    return { to: CUSTOM_MCP_BEGIN_TO.LANDING, status: INTEGRATION_LANDING_STATUS.NOT_PERMITTED };
  }

  const opened = Option.getOrUndefined(
    openCredential(ring, { userId: row.userId, serverId: row.id }, row.sealed),
  );

  return opened?.kind === CUSTOM_MCP_AUTH.OAUTH && opened.authorizationUrl !== undefined
    ? { to: CUSTOM_MCP_BEGIN_TO.AUTHORIZATION, url: opened.authorizationUrl }
    : expired;
});

/** What the authorization server sent the browser back to the callback with, and the account the browser's own session names. */
export interface CustomMcpCallback {
  readonly browserAccount: string | undefined;
  readonly state: string | null;
  readonly code: string | null;
  readonly issuer: string | null;
  readonly error: string | null;
}

/** How the sign-in that carries the state settled; it stands only where it connected the server. */
const settledLanding = Effect.fn("web/customMcpSettledLanding")(function* (
  ring: KeyRing,
  callback: CustomMcpCallback,
  state: string,
): Effect.fn.Return<
  IntegrationLandingStatus,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient
> {
  const row = yield* hostedStoreOrUnavailable(readCustomMcpSignIn(state));

  if (row?.sealed === undefined) return INTEGRATION_LANDING_STATUS.EXPIRED;

  // Note that only the member who began the sign-in, signed in to us in this browser, completes it, so a forwarded sign-in address puts no one else's grant on their server.
  if (callback.browserAccount !== row.userId) return INTEGRATION_LANDING_STATUS.NOT_PERMITTED;
  const now = yield* DateTime.nowAsDate;

  if (!signInStands(row.stateIssuedAt, now)) return INTEGRATION_LANDING_STATUS.EXPIRED;

  if (callback.error !== null || callback.code === null) {
    return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  }

  const owner = { userId: row.userId, serverId: row.id };
  const opened = Option.getOrUndefined(openCredential(ring, owner, row.sealed));

  if (opened?.kind !== CUSTOM_MCP_AUTH.OAUTH) return INTEGRATION_LANDING_STATUS.UNAVAILABLE;

  const completed = yield* completeSignIn(
    opened,
    row.url,
    state,
    callback.code,
    callback.issuer ?? undefined,
  );

  if (Result.isFailure(completed)) return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;

  const listed = yield* Effect.result(
    listMcpToolSchemas(row.url, bearerCredential(completed.success.accessToken)),
  );

  if (Result.isFailure(listed) || !keepableTools(listed.success)) {
    return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  }

  const connected = yield* hostedStoreOrUnavailable(
    completeCustomMcpSignIn(row.id, {
      state,
      sealed: sealCredential(ring, owner, completed.success.credential),
      tools: listed.success,
      at: now,
    }),
  );

  return connected ? INTEGRATION_LANDING_STATUS.CONNECTED : INTEGRATION_LANDING_STATUS.EXPIRED;
});

/**
 * How a sign-in the browser returned from settled: the code traded for the
 * grant, the server's tools listed with it, and the server connected,
 * which clears its state; or why not, its state cleared all the same, so a
 * sign-in settles once.
 */
export const settleCustomMcpSignIn = Effect.fn("web/settleCustomMcpSignIn")(function* (
  ring: KeyRing,
  callback: CustomMcpCallback,
): Effect.fn.Return<
  IntegrationLandingStatus,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient
> {
  const { state } = callback;

  if (state === null) return INTEGRATION_LANDING_STATUS.EXPIRED;
  const landed = yield* settledLanding(ring, callback, state);

  if (landed !== INTEGRATION_LANDING_STATUS.CONNECTED) {
    yield* hostedStoreOrUnavailable(endCustomMcpSignIn(state));
  }

  return landed;
});

/** The member's server of that name removed, where they keep one, answering their servers as they then stand. */
export const deleteCustomMcpServer = Effect.fn("web/deleteCustomMcpServer")(function* (
  userId: string,
  name: string,
): Effect.fn.Return<CustomMcpServersAnswer, HostedRefusal, DatabaseServices> {
  yield* hostedStoreOrUnavailable(removeCustomMcpServer(userId, name));

  return yield* serversAnswer(userId);
});
