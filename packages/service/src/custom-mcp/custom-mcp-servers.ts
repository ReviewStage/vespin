import { randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  addCustomMcpServer as addServerRow,
  beginCustomMcpSignIn,
  completeCustomMcpSignIn,
  endCustomMcpSignIn,
  type HeldCustomMcpServer,
  type ListedCustomMcpServer,
  listCustomMcpServers,
  readCustomMcpServer,
  readCustomMcpSignIn,
  removeCustomMcpServer,
  renameCustomMcpServer,
  replaceCustomMcpServer,
} from "@repo/database/models/custom-mcp-server-store";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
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
  type CustomMcpUpdateAnswer,
  type CustomMcpUpdateRequest,
} from "@repo/features/custom-mcp-wire";
import {
  INTEGRATION_LANDING_STATUS,
  type IntegrationLandingStatus,
} from "@repo/features/integration-wire";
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
  type McpToolsFailure,
  type McpToolsFailureReason,
} from "../integrations/mcp-tools.js";
import {
  type CustomMcpCredential,
  type CustomMcpHeaderCredential,
  type CustomMcpOAuthCredential,
  openCredential,
  sealCredential,
} from "./custom-mcp-credential.js";
import {
  beginSignIn,
  completeSignIn,
  type SignInRefusal,
  safeOAuthErrorCode,
} from "./custom-mcp-oauth.js";
import { resolvesPublicly } from "./public-fetch.js";

type CustomMcpHeaderAdd = Extract<CustomMcpAddRequest, { auth: typeof CUSTOM_MCP_AUTH.HEADER }>;

type CustomMcpOAuthAdd = Extract<CustomMcpAddRequest, { auth: typeof CUSTOM_MCP_AUTH.OAUTH }>;

type CustomMcpHeaderUpdate = Extract<
  CustomMcpUpdateRequest,
  { auth: typeof CUSTOM_MCP_AUTH.HEADER }
>;

type CustomMcpOAuthUpdate = Extract<CustomMcpUpdateRequest, { auth: typeof CUSTOM_MCP_AUTH.OAUTH }>;

const SIGN_IN_WINDOW = Duration.minutes(15);

const decodeTools = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));

export function keepableTools(tools: readonly McpToolSchema[]): boolean {
  return !JSON.stringify(tools).includes("\\u0000");
}

const LISTING_FAILURE: Readonly<Record<McpToolsFailureReason, CustomMcpAddFailure>> = {
  [MCP_TOOLS_FAILURE.REFUSED]: CUSTOM_MCP_ADD_FAILURE.REFUSED,
  [MCP_TOOLS_FAILURE.UNREACHABLE]: CUSTOM_MCP_ADD_FAILURE.UNREACHABLE,
  [MCP_TOOLS_FAILURE.REJECTED]: CUSTOM_MCP_ADD_FAILURE.NOT_MCP,
  [MCP_TOOLS_FAILURE.UNREADABLE]: CUSTOM_MCP_ADD_FAILURE.NOT_MCP,
};

function failed(reason: CustomMcpAddFailure): CustomMcpAddAnswer {
  return { added: false, reason };
}

const decodePastedClient = Schema.decodeUnknownOption(
  Schema.Struct({
    client_id: Schema.String,
    client_secret: Schema.optionalKey(Schema.String),
  }),
);

function pastedClientOf(credential: CustomMcpOAuthCredential) {
  return credential.pastedClient
    ? Option.getOrUndefined(decodePastedClient(credential.client))
    : undefined;
}

function shownCredential(credential: CustomMcpCredential | undefined) {
  if (credential === undefined) return undefined;

  if (credential.kind === CUSTOM_MCP_AUTH.HEADER) return { headerName: credential.header };
  const client = pastedClientOf(credential);

  return client === undefined
    ? undefined
    : { client: { id: client.client_id, secretSaved: client.client_secret !== undefined } };
}

function openedOf(
  ring: KeyRing,
  userId: string,
  row: Pick<HeldCustomMcpServer, "id" | "sealed">,
): CustomMcpCredential | undefined {
  return row.sealed === undefined
    ? undefined
    : Option.getOrUndefined(openCredential(ring, { userId, serverId: row.id }, row.sealed));
}

function wireServer(ring: KeyRing | undefined, userId: string, row: ListedCustomMcpServer) {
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
    ...(ring === undefined ? undefined : shownCredential(openedOf(ring, userId, row))),
  };
}

function headerOf(request: CustomMcpHeaderAdd): CustomMcpHeaderCredential {
  return {
    kind: CUSTOM_MCP_AUTH.HEADER,
    header: request.headerName.toLowerCase(),
    value: request.headerValue,
  };
}

function headerCredential(header: CustomMcpHeaderCredential | undefined): McpCredential {
  return header === undefined
    ? undefined
    : { header: header.header, value: header.value, secret: header.value };
}

function beginUrlOf(serviceUrl: string, state: string): string {
  const url = new URL(HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_BEGIN, serviceUrl);
  url.searchParams.set(CUSTOM_MCP_CALLBACK_QUERY.STATE, state);

  return url.href;
}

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
  ring: KeyRing | undefined,
  userId: string,
): Effect.fn.Return<CustomMcpServersAnswer, HostedRefusal, DatabaseServices> {
  const rows = yield* hostedStoreOrUnavailable(listCustomMcpServers(userId));

  return { servers: rows.map((row) => wireServer(ring, userId, row)) };
});

export const listCustomMcpServersAnswer = serversAnswer;

const refusedBeforeSending = Effect.fn("web/customMcpRefusedBeforeSending")(function* (
  userId: string,
  request: CustomMcpAddRequest,
): Effect.fn.Return<CustomMcpAddFailure | undefined, HostedRefusal, DatabaseServices> {
  const standing = yield* hostedStoreOrUnavailable(listCustomMcpServers(userId));

  const named = standing.find((each) => each.name === request.name);

  if (named !== undefined && named.status !== CUSTOM_MCP_STATUS.DRAFT) {
    return CUSTOM_MCP_ADD_FAILURE.NAME_TAKEN;
  }

  const servers = standing.filter((each) => each.status !== CUSTOM_MCP_STATUS.DRAFT);

  if (named === undefined && servers.length >= CUSTOM_MCP_BOUNDS.MAX_SERVERS) {
    return CUSTOM_MCP_ADD_FAILURE.TOO_MANY;
  }

  return (yield* resolvesPublicly(request.url))
    ? undefined
    : CUSTOM_MCP_ADD_FAILURE.BLOCKED_ADDRESS;
});

const addedAnswer = Effect.fn("web/customMcpAddedAnswer")(function* (
  ring: KeyRing,
  userId: string,
  added: boolean,
  signInUrl?: string,
): Effect.fn.Return<CustomMcpAddAnswer, HostedRefusal, DatabaseServices> {
  if (!added) return failed(CUSTOM_MCP_ADD_FAILURE.NAME_TAKEN);
  const { servers } = yield* serversAnswer(ring, userId);

  return signInUrl === undefined ? { added: true, servers } : { added: true, servers, signInUrl };
});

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

  return yield* addedAnswer(ring, userId, added);
});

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

  return yield* addedAnswer(ring, userId, added, beginUrlOf(serviceUrl, state));
});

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

function updateRefused(reason: CustomMcpAddFailure): CustomMcpUpdateAnswer {
  return { updated: false, reason };
}

const updatedAnswer = Effect.fn("web/customMcpUpdatedAnswer")(function* (
  ring: KeyRing,
  userId: string,
  updated: boolean,
  signInUrl?: string,
): Effect.fn.Return<CustomMcpUpdateAnswer, HostedRefusal, DatabaseServices> {
  if (!updated) return updateRefused(CUSTOM_MCP_ADD_FAILURE.GONE);
  const { servers } = yield* serversAnswer(ring, userId);

  return signInUrl === undefined
    ? { updated: true, servers }
    : { updated: true, servers, signInUrl };
});

function headerKept(
  request: CustomMcpHeaderUpdate,
  standing: CustomMcpCredential | undefined,
): CustomMcpHeaderCredential | undefined {
  const saved = standing?.kind === CUSTOM_MCP_AUTH.HEADER ? standing.value : undefined;
  const value = request.headerValue ?? saved;

  return value === undefined
    ? undefined
    : { kind: CUSTOM_MCP_AUTH.HEADER, header: request.headerName.toLowerCase(), value };
}

function clientKept(
  request: CustomMcpOAuthUpdate,
  standing: CustomMcpCredential | undefined,
): CustomMcpOAuthAdd["client"] {
  const { client } = request;

  if (client === undefined || client.secret !== undefined) return client;
  const saved = standing?.kind === CUSTOM_MCP_AUTH.OAUTH ? pastedClientOf(standing) : undefined;

  return saved?.client_id === client.id && saved.client_secret !== undefined
    ? { id: client.id, secret: saved.client_secret }
    : client;
}

function connectionStands(
  row: HeldCustomMcpServer,
  standing: CustomMcpCredential | undefined,
  request: CustomMcpUpdateRequest,
): boolean {
  if (request.url !== row.url || request.auth !== row.auth) return false;

  switch (request.auth) {
    case CUSTOM_MCP_AUTH.NONE:
      return true;
    case CUSTOM_MCP_AUTH.HEADER:
      return (
        standing?.kind === CUSTOM_MCP_AUTH.HEADER &&
        request.headerValue === undefined &&
        request.headerName.toLowerCase() === standing.header
      );
    case CUSTOM_MCP_AUTH.OAUTH:
      return (
        standing?.kind === CUSTOM_MCP_AUTH.OAUTH &&
        request.client?.secret === undefined &&
        request.client?.id === pastedClientOf(standing)?.client_id
      );
  }
}

const replaceOAuthServer = Effect.fn("web/replaceOAuthCustomMcpServer")(function* (
  ring: KeyRing,
  row: HeldCustomMcpServer,
  standing: CustomMcpCredential | undefined,
  request: CustomMcpOAuthUpdate,
  serviceUrl: string,
): Effect.fn.Return<CustomMcpUpdateAnswer, HostedRefusal, DatabaseServices> {
  const { name, url, auth } = request;
  const client = clientKept(request, standing);
  const asked = { name, url, auth, ...(client === undefined ? undefined : { client }) };
  const state = mintIntegrationState();
  const begun = yield* beginSignIn(oauthOf(asked, serviceUrl), url, state);

  if (Result.isFailure(begun)) return updateRefused(begun.failure);
  const { id, userId } = row;

  const replaced = yield* hostedStoreOrUnavailable(
    replaceCustomMcpServer({
      id,
      userId,
      name,
      url,
      auth,
      status: CUSTOM_MCP_STATUS.SIGN_IN,
      sealed: sealCredential(ring, { userId, serverId: id }, begun.success.credential),
      tools: [],
      at: yield* DateTime.nowAsDate,
      state,
    }),
  );

  return yield* updatedAnswer(ring, userId, replaced, beginUrlOf(serviceUrl, state));
});

const replaceListedServer = Effect.fn("web/replaceListedCustomMcpServer")(function* (
  ring: KeyRing,
  row: HeldCustomMcpServer,
  standing: CustomMcpCredential | undefined,
  request: Exclude<CustomMcpUpdateRequest, CustomMcpOAuthUpdate>,
): Effect.fn.Return<
  CustomMcpUpdateAnswer,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient
> {
  const { name, url, auth } = request;
  const header = auth === CUSTOM_MCP_AUTH.HEADER ? headerKept(request, standing) : undefined;

  if (auth === CUSTOM_MCP_AUTH.HEADER && header === undefined) {
    return updateRefused(CUSTOM_MCP_ADD_FAILURE.REFUSED);
  }

  const listed = yield* Effect.result(listMcpToolSchemas(url, headerCredential(header)));

  if (Result.isFailure(listed)) return updateRefused(LISTING_FAILURE[listed.failure.reason]);

  if (!keepableTools(listed.success)) return updateRefused(CUSTOM_MCP_ADD_FAILURE.NOT_MCP);
  const { id, userId } = row;

  const replaced = yield* hostedStoreOrUnavailable(
    replaceCustomMcpServer({
      id,
      userId,
      name,
      url,
      auth,
      status: CUSTOM_MCP_STATUS.CONNECTED,
      sealed:
        header === undefined ? undefined : sealCredential(ring, { userId, serverId: id }, header),
      tools: listed.success,
      at: yield* DateTime.nowAsDate,
    }),
  );

  return yield* updatedAnswer(ring, userId, replaced);
});

export const updateCustomMcpServer = Effect.fn("web/updateCustomMcpServer")(function* (
  ring: KeyRing,
  userId: string,
  request: CustomMcpUpdateRequest,
  serviceUrl: string,
): Effect.fn.Return<
  CustomMcpUpdateAnswer,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient
> {
  const { server, name, url } = request;
  const row = yield* hostedStoreOrUnavailable(readCustomMcpServer(userId, server));

  if (row === undefined || row.status === CUSTOM_MCP_STATUS.DRAFT) {
    return updateRefused(CUSTOM_MCP_ADD_FAILURE.GONE);
  }

  if (
    name !== server &&
    (yield* hostedStoreOrUnavailable(readCustomMcpServer(userId, name))) !== undefined
  ) {
    return updateRefused(CUSTOM_MCP_ADD_FAILURE.NAME_TAKEN);
  }

  const standing = openedOf(ring, userId, row);

  if (connectionStands(row, standing, request)) {
    const at = yield* DateTime.nowAsDate;

    const renamed = yield* hostedStoreOrUnavailable(
      renameCustomMcpServer(userId, row.id, { name, at }),
    );

    return yield* updatedAnswer(ring, userId, renamed);
  }

  if (!(yield* resolvesPublicly(url))) {
    return updateRefused(CUSTOM_MCP_ADD_FAILURE.BLOCKED_ADDRESS);
  }

  return request.auth === CUSTOM_MCP_AUTH.OAUTH
    ? yield* replaceOAuthServer(ring, row, standing, request, serviceUrl)
    : yield* replaceListedServer(ring, row, standing, request);
});

export const signInCustomMcpServer = Effect.fn("web/signInCustomMcpServer")(function* (
  ring: KeyRing,
  userId: string,
  name: string,
  serviceUrl: string,
): Effect.fn.Return<CustomMcpSignInAnswer, HostedRefusal, DatabaseServices> {
  const row = yield* hostedStoreOrUnavailable(readCustomMcpServer(userId, name));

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

  return begunOnRow
    ? { started: true, signInUrl: beginUrlOf(serviceUrl, state) }
    : { started: false, reason: CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN };
});

export const CUSTOM_MCP_BEGIN_TO = {
  AUTHORIZATION: "authorization",
  SIGN_IN: "sign-in",
  LANDING: "landing",
} as const;

export type CustomMcpBeginTarget =
  | { readonly to: typeof CUSTOM_MCP_BEGIN_TO.AUTHORIZATION; readonly url: string }
  | { readonly to: typeof CUSTOM_MCP_BEGIN_TO.SIGN_IN }
  | {
      readonly to: typeof CUSTOM_MCP_BEGIN_TO.LANDING;
      readonly status: IntegrationLandingStatus;
    };

function signInStands(issuedAt: Date | undefined, now: Date): boolean {
  return (
    issuedAt !== undefined &&
    now.getTime() - issuedAt.getTime() <= Duration.toMillis(SIGN_IN_WINDOW)
  );
}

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

export interface CustomMcpCallback {
  readonly browserAccount: string | undefined;
  readonly state: string | null;
  readonly code: string | null;
  readonly issuer: string | null;
  readonly error: string | null;
}

const CUSTOM_MCP_CALLBACK_STAGE = {
  STATE_MISSING: "state-missing",
  ACCOUNT_MISMATCH: "account-mismatch",
  STATE_EXPIRED: "state-expired",
  CALLBACK_ERROR: "callback-error",
  CREDENTIAL_OPEN: "credential-open",
  TOKEN_EXCHANGE: "token-exchange",
  TOOLS_LIST: "tools-list",
  TOOLS_UNKEEPABLE: "tools-unkeepable",
  STORE_COMMIT: "store-commit",
} as const;

type CustomMcpCallbackStage =
  (typeof CUSTOM_MCP_CALLBACK_STAGE)[keyof typeof CUSTOM_MCP_CALLBACK_STAGE];

interface CallbackServer {
  readonly serverId?: string | undefined;
  readonly url?: string | undefined;
}

function hostOf(url: string | undefined): string | undefined {
  return url === undefined ? undefined : URL.parse(url)?.hostname;
}

const landedAt = (
  status: IntegrationLandingStatus,
  stage: CustomMcpCallbackStage,
  server: CallbackServer,
  detail: Readonly<Record<string, string | number | boolean>> = {},
) =>
  Effect.as(
    Effect.logWarning("custom MCP sign-in callback did not connect", {
      stage,
      status,
      serverId: server.serverId,
      serverHost: hostOf(server.url),
      ...detail,
    }),
    status,
  );

function refusalDetail(refusal: SignInRefusal) {
  return {
    failure: refusal.failure,
    kind: refusal.kind,
    ...(refusal.errorName === undefined ? undefined : { errorName: refusal.errorName }),
    ...(refusal.oauthError === undefined ? undefined : { oauthError: refusal.oauthError }),
    ...(refusal.httpStatus === undefined ? undefined : { httpStatus: refusal.httpStatus }),
  };
}

function listingDetail(failure: McpToolsFailure) {
  return {
    reason: failure.reason,
    ...(failure.code === undefined ? undefined : { code: failure.code }),
    ...(failure.serverMessage === undefined ? undefined : { serverMessage: failure.serverMessage }),
  };
}

function toolsDetail(tools: readonly McpToolSchema[]) {
  const written = JSON.stringify(tools);

  return { tools: tools.length, chars: written.length, nul: written.includes("\\u0000") };
}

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
  const STAGE = CUSTOM_MCP_CALLBACK_STAGE;
  const STATUS = INTEGRATION_LANDING_STATUS;

  if (row?.sealed === undefined) {
    return yield* landedAt(STATUS.EXPIRED, STAGE.STATE_MISSING, {
      serverId: row?.id,
      url: row?.url,
    });
  }

  const server = { serverId: row.id, url: row.url };

  if (callback.browserAccount !== row.userId) {
    return yield* landedAt(STATUS.NOT_PERMITTED, STAGE.ACCOUNT_MISMATCH, server, {
      signedIn: callback.browserAccount !== undefined,
    });
  }

  const now = yield* DateTime.nowAsDate;

  if (!signInStands(row.stateIssuedAt, now)) {
    return yield* landedAt(STATUS.EXPIRED, STAGE.STATE_EXPIRED, server);
  }

  if (callback.error !== null || callback.code === null) {
    const error = safeOAuthErrorCode(callback.error);

    return yield* landedAt(STATUS.NOT_COMPLETED, STAGE.CALLBACK_ERROR, server, {
      ...(error === undefined ? undefined : { error }),
      errored: callback.error !== null,
      coded: callback.code !== null,
    });
  }

  const owner = { userId: row.userId, serverId: row.id };
  const opened = Option.getOrUndefined(openCredential(ring, owner, row.sealed));

  if (opened?.kind !== CUSTOM_MCP_AUTH.OAUTH) {
    return yield* landedAt(STATUS.UNAVAILABLE, STAGE.CREDENTIAL_OPEN, server);
  }

  const completed = yield* completeSignIn(
    opened,
    row.url,
    state,
    callback.code,
    callback.issuer ?? undefined,
  );

  if (Result.isFailure(completed)) {
    return yield* landedAt(
      STATUS.NOT_COMPLETED,
      STAGE.TOKEN_EXCHANGE,
      server,
      refusalDetail(completed.failure),
    );
  }

  const listed = yield* Effect.result(
    listMcpToolSchemas(row.url, bearerCredential(completed.success.accessToken)),
  );

  if (Result.isFailure(listed)) {
    return yield* landedAt(
      STATUS.NOT_COMPLETED,
      STAGE.TOOLS_LIST,
      server,
      listingDetail(listed.failure),
    );
  }

  if (!keepableTools(listed.success)) {
    return yield* landedAt(
      STATUS.NOT_COMPLETED,
      STAGE.TOOLS_UNKEEPABLE,
      server,
      toolsDetail(listed.success),
    );
  }

  const connected = yield* hostedStoreOrUnavailable(
    completeCustomMcpSignIn(row.id, {
      state,
      sealed: sealCredential(ring, owner, completed.success.credential),
      tools: listed.success,
      at: now,
    }),
  ).pipe(Effect.tapError(() => landedAt(STATUS.UNAVAILABLE, STAGE.STORE_COMMIT, server)));

  return connected ? STATUS.CONNECTED : yield* landedAt(STATUS.EXPIRED, STAGE.STORE_COMMIT, server);
});

export const settleCustomMcpSignIn = Effect.fn("web/settleCustomMcpSignIn")(function* (
  ring: KeyRing,
  callback: CustomMcpCallback,
): Effect.fn.Return<
  IntegrationLandingStatus,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient
> {
  const { state } = callback;

  if (state === null) {
    return yield* landedAt(
      INTEGRATION_LANDING_STATUS.EXPIRED,
      CUSTOM_MCP_CALLBACK_STAGE.STATE_MISSING,
      {},
    );
  }

  const landed = yield* settledLanding(ring, callback, state);

  if (landed !== INTEGRATION_LANDING_STATUS.CONNECTED) {
    yield* hostedStoreOrUnavailable(endCustomMcpSignIn(state));
  }

  return landed;
});

export const deleteCustomMcpServer = Effect.fn("web/deleteCustomMcpServer")(function* (
  userId: string,
  name: string,
): Effect.fn.Return<void, HostedRefusal, DatabaseServices> {
  yield* hostedStoreOrUnavailable(removeCustomMcpServer(userId, name));
});
