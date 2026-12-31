import { Schema as EffectSchema } from "effect";
import { countedNumber } from "../counted-number.js";
import { integrationConnectionOf } from "../integrations/integrations-wire.js";
import { literalsReadingUnknown } from "../lenient-read.js";
import { WORKSPACE_MCP_SERVER_NAMES } from "../mcp-server.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";

const workspaceField = { workspaceId: EffectSchema.optionalKey(workspaceIdSchema) };

export const customMcpListRequestSchema = EffectSchema.Struct(workspaceField);

export const CUSTOM_MCP_BOUNDS = {
  MAX_NAME_CHARS: 32,
  MAX_URL_CHARS: 2048,
  MAX_HEADER_NAME_CHARS: 128,
  MAX_HEADER_VALUE_CHARS: 8 * 1024,
  MAX_SERVERS: 20,
  MAX_DRAFTS: 3,
  MAX_CLIENT_CHARS: 2048,
} as const;

export const CUSTOM_MCP_AUTH = {
  NONE: "none",
  HEADER: "header",
  OAUTH: "oauth",
} as const;

export type CustomMcpAuth = (typeof CUSTOM_MCP_AUTH)[keyof typeof CUSTOM_MCP_AUTH];

export const CUSTOM_MCP_STATUS = {
  CONNECTED: "connected",
  SIGN_IN: "sign-in",
  EXPIRED: "expired",
  DRAFT: "draft",
} as const;

export type CustomMcpStatus = (typeof CUSTOM_MCP_STATUS)[keyof typeof CUSTOM_MCP_STATUS];

export const CUSTOM_MCP_ADD_FAILURE = {
  NAME_TAKEN: "name-taken",
  TOO_MANY: "too-many",
  BLOCKED_ADDRESS: "blocked-address",
  UNREACHABLE: "unreachable",
  REFUSED: "refused",
  NOT_MCP: "not-mcp",
  NO_SIGN_IN: "no-sign-in",
  GONE: "gone",
} as const;

export type CustomMcpAddFailure =
  (typeof CUSTOM_MCP_ADD_FAILURE)[keyof typeof CUSTOM_MCP_ADD_FAILURE];

const NAME_PATTERN = /^[a-z](?:[a-z0-9-]*[a-z0-9])?$/u;

const HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u;

const HELD_HEADER_NAMES: ReadonlySet<string> = new Set([
  "accept",
  "connection",
  "content-length",
  "content-type",
  "cookie",
  "expect",
  "forwarded",
  "host",
  "keep-alive",
  "last-event-id",
  "mcp-protocol-version",
  "mcp-session-id",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "via",
]);

const HELD_HEADER_PREFIXES = ["proxy-", "sec-", "x-forwarded-"] as const;

function headerNameHeld(name: string): boolean {
  const lower = name.toLowerCase();

  return (
    HELD_HEADER_NAMES.has(lower) || HELD_HEADER_PREFIXES.some((prefix) => lower.startsWith(prefix))
  );
}

export function customMcpNameReserved(name: string): boolean {
  return WORKSPACE_MCP_SERVER_NAMES.has(name) || integrationConnectionOf(name) !== undefined;
}

export const customMcpNameSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(CUSTOM_MCP_BOUNDS.MAX_NAME_CHARS),
  EffectSchema.isPattern(NAME_PATTERN),
  EffectSchema.makeFilter((name: string) => !customMcpNameReserved(name), {
    message: "a built-in integration or the service's own server goes by this name",
  }),
);

function isHttpsAddress(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);

  return url.protocol === "https:" && url.username === "" && url.password === "";
}

export const customMcpUrlSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(CUSTOM_MCP_BOUNDS.MAX_URL_CHARS),
  EffectSchema.makeFilter(isHttpsAddress, { message: "an https address with no credential in it" }),
);

const customMcpServerSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  url: EffectSchema.String,
  auth: literalsReadingUnknown(Object.values(CUSTOM_MCP_AUTH), CUSTOM_MCP_AUTH.NONE),
  status: literalsReadingUnknown(Object.values(CUSTOM_MCP_STATUS), CUSTOM_MCP_STATUS.CONNECTED),
  tools: countedNumber,
  createdAt: countedNumber,
  headerName: EffectSchema.optionalKey(EffectSchema.String),
  client: EffectSchema.optionalKey(
    EffectSchema.Struct({ id: EffectSchema.String, secretSaved: EffectSchema.Boolean }),
  ),
});

export const customMcpServersAnswerSchema = EffectSchema.Struct({
  servers: EffectSchema.Array(customMcpServerSchema),
});

export type CustomMcpServersAnswer = typeof customMcpServersAnswerSchema.Type;

export const customMcpHeaderNameSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(CUSTOM_MCP_BOUNDS.MAX_HEADER_NAME_CHARS),
  EffectSchema.isPattern(HEADER_NAME_PATTERN),
  EffectSchema.makeFilter((name: string) => !headerNameHeld(name)),
);

const headerValueSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(CUSTOM_MCP_BOUNDS.MAX_HEADER_VALUE_CHARS),
);

const clientPartSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(CUSTOM_MCP_BOUNDS.MAX_CLIENT_CHARS),
);

const customMcpClientSchema = EffectSchema.Struct({
  id: clientPartSchema,
  secret: EffectSchema.optionalKey(clientPartSchema),
});

export const customMcpAddRequestSchema = EffectSchema.Union([
  EffectSchema.Struct({
    name: customMcpNameSchema,
    url: customMcpUrlSchema,
    auth: EffectSchema.Literal(CUSTOM_MCP_AUTH.NONE),
    ...workspaceField,
  }),
  EffectSchema.Struct({
    name: customMcpNameSchema,
    url: customMcpUrlSchema,
    auth: EffectSchema.Literal(CUSTOM_MCP_AUTH.HEADER),
    headerName: customMcpHeaderNameSchema,
    headerValue: headerValueSchema,
    ...workspaceField,
  }),
  EffectSchema.Struct({
    name: customMcpNameSchema,
    url: customMcpUrlSchema,
    auth: EffectSchema.Literal(CUSTOM_MCP_AUTH.OAUTH),
    client: EffectSchema.optionalKey(customMcpClientSchema),
    ...workspaceField,
  }),
]);

export type CustomMcpAddRequest = typeof customMcpAddRequestSchema.Type;

const addFailureSchema = literalsReadingUnknown(
  Object.values(CUSTOM_MCP_ADD_FAILURE),
  CUSTOM_MCP_ADD_FAILURE.UNREACHABLE,
);

export const customMcpAddAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    added: EffectSchema.Literal(true),
    servers: customMcpServersAnswerSchema.fields.servers,
    signInUrl: EffectSchema.optionalKey(EffectSchema.String),
  }),
  EffectSchema.Struct({
    added: EffectSchema.Literal(false),
    reason: addFailureSchema,
  }),
]);

export type CustomMcpAddAnswer = typeof customMcpAddAnswerSchema.Type;

export const customMcpReconnectRequestSchema = EffectSchema.Union([
  EffectSchema.Struct({
    server: EffectSchema.String,
    name: customMcpNameSchema,
    url: customMcpUrlSchema,
    auth: EffectSchema.Literal(CUSTOM_MCP_AUTH.NONE),
    ...workspaceField,
  }),
  EffectSchema.Struct({
    server: EffectSchema.String,
    name: customMcpNameSchema,
    url: customMcpUrlSchema,
    auth: EffectSchema.Literal(CUSTOM_MCP_AUTH.HEADER),
    headerName: customMcpHeaderNameSchema,
    headerValue: EffectSchema.optionalKey(headerValueSchema),
    ...workspaceField,
  }),
  EffectSchema.Struct({
    server: EffectSchema.String,
    name: customMcpNameSchema,
    url: customMcpUrlSchema,
    auth: EffectSchema.Literal(CUSTOM_MCP_AUTH.OAUTH),
    client: EffectSchema.optionalKey(customMcpClientSchema),
    ...workspaceField,
  }),
]);

export type CustomMcpReconnectRequest = typeof customMcpReconnectRequestSchema.Type;

export const customMcpUpdateRequestSchema = EffectSchema.Union([
  ...customMcpReconnectRequestSchema.members,
  EffectSchema.Struct({
    server: EffectSchema.String,
    name: customMcpNameSchema,
    ...workspaceField,
  }),
]);

export type CustomMcpUpdateRequest = typeof customMcpUpdateRequestSchema.Type;

export const customMcpUpdateAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    updated: EffectSchema.Literal(true),
    servers: customMcpServersAnswerSchema.fields.servers,
    signInUrl: EffectSchema.optionalKey(EffectSchema.String),
  }),
  EffectSchema.Struct({
    updated: EffectSchema.Literal(false),
    reason: addFailureSchema,
  }),
]);

export type CustomMcpUpdateAnswer = typeof customMcpUpdateAnswerSchema.Type;

export const customMcpDeleteRequestSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  ...workspaceField,
});

export const customMcpSignInRequestSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  ...workspaceField,
});

export const customMcpSignInAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ started: EffectSchema.Literal(true), signInUrl: EffectSchema.String }),
  EffectSchema.Struct({ started: EffectSchema.Literal(false), reason: addFailureSchema }),
]);

export type CustomMcpSignInAnswer = typeof customMcpSignInAnswerSchema.Type;
