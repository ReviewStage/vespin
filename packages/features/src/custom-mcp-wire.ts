import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { WORKSPACE_MCP_SERVER_NAMES } from "./agent-tools.js";
import { integrationConnectionOf } from "./integration-wire.js";
import { countedNumber } from "./service-wire.js";

/**
 * custom-mcp-wire.ts -- a member's own remote MCP servers, as Settings lists, adds, and removes them.
 *
 * A member adds any remote MCP server as an integration of their own, behind
 * the Custom MCP servers workspace experiment. `GET /api/account/custom-mcp-servers`
 * lists them, `POST` adds one, and `POST /api/account/custom-mcp-servers/delete`
 * removes one. A server is named once, by the member: that name is the
 * connection's name everywhere an integration's is (a coding agent's
 * switches and its tools' prefix), so it is a lowercase slug no built-in
 * integration and no server of the service's own already goes by, and it is
 * never renamed.
 *
 * An add connects to the server once and lists its tools before it saves
 * anything: a server that cannot be reached, refuses the credential, or
 * answers as no MCP server is not saved, and the answer says why. A header's
 * value travels once, in the add's body, and is never answered again.
 */

export const CUSTOM_MCP_BOUNDS = {
  /** The longest name taken. */
  MAX_NAME_CHARS: 32,
  /** The longest address taken. */
  MAX_URL_CHARS: 2048,
  /** The longest header name taken. */
  MAX_HEADER_NAME_CHARS: 128,
  /** The longest header value taken: 8 KB of characters. */
  MAX_HEADER_VALUE_CHARS: 8 * 1024,
  /** The most servers one member keeps. */
  MAX_SERVERS: 20,
} as const;

/** How the service signs in to a member's server. */
export const CUSTOM_MCP_AUTH = {
  /** No credential: the server is open. */
  NONE: "none",
  /** One header, such as `Authorization: Bearer …` or `X-API-Key: …`, sent on every request. */
  HEADER: "header",
} as const;

export type CustomMcpAuth = (typeof CUSTOM_MCP_AUTH)[keyof typeof CUSTOM_MCP_AUTH];

/** Where a member's server stands. */
export const CUSTOM_MCP_STATUS = {
  /** Its last connection listed its tools. */
  CONNECTED: "connected",
} as const;

export type CustomMcpStatus = (typeof CUSTOM_MCP_STATUS)[keyof typeof CUSTOM_MCP_STATUS];

/** Why an add saved nothing. */
export const CUSTOM_MCP_ADD_FAILURE = {
  /** The member already keeps a server of that name. */
  NAME_TAKEN: "name-taken",
  /** The member keeps as many servers as one may. */
  TOO_MANY: "too-many",
  /** The address resolves to a private, loopback, or link-local network, which the service never reaches. */
  BLOCKED_ADDRESS: "blocked-address",
  /** The server did not answer, or not in time. */
  UNREACHABLE: "unreachable",
  /** The server refused the credential, or asked for one where none was given. */
  REFUSED: "refused",
  /** The server answered, but not as an MCP server that lists its tools. */
  NOT_MCP: "not-mcp",
  /** The Custom MCP servers experiment is on in none of the member's workspaces. */
  EXPERIMENT_OFF: "experiment-off",
} as const;

export type CustomMcpAddFailure =
  (typeof CUSTOM_MCP_ADD_FAILURE)[keyof typeof CUSTOM_MCP_ADD_FAILURE];

const NAME_PATTERN = /^[a-z](?:[a-z0-9-]*[a-z0-9])?$/u;

const HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u;

/** Header names a credential never takes: those that route or frame the request, and the MCP client's own. */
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

/** Whether a name is free of every name the service's own servers and built-in integrations go by. */
function customMcpNameReserved(name: string): boolean {
  return WORKSPACE_MCP_SERVER_NAMES.has(name) || integrationConnectionOf(name) !== undefined;
}

/** A server's name: a lowercase slug of letters, digits, and inner hyphens, no built-in name. */
const customMcpNameSchema = EffectSchema.String.check(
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

/** A server's address: an https URL with no credential in it. */
const customMcpUrlSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(CUSTOM_MCP_BOUNDS.MAX_URL_CHARS),
  EffectSchema.makeFilter(isHttpsAddress, { message: "an https address with no credential in it" }),
);

const customMcpServerSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  url: EffectSchema.String,
  auth: literalsReadingUnknown(Object.values(CUSTOM_MCP_AUTH), CUSTOM_MCP_AUTH.NONE),
  status: literalsReadingUnknown(Object.values(CUSTOM_MCP_STATUS), CUSTOM_MCP_STATUS.CONNECTED),
  /** How many tools its last listing held. */
  tools: countedNumber,
  /** When it was added, in epoch milliseconds. */
  createdAt: countedNumber,
});

/** The member's servers in name order (GET, a delete's answer, and a saved add's). */
export const customMcpServersAnswerSchema = EffectSchema.Struct({
  servers: EffectSchema.Array(customMcpServerSchema),
});

export type CustomMcpServersAnswer = typeof customMcpServersAnswerSchema.Type;

/** A credential's header name: a token, and none that routes or frames the request. */
const headerNameSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(CUSTOM_MCP_BOUNDS.MAX_HEADER_NAME_CHARS),
  EffectSchema.isPattern(HEADER_NAME_PATTERN),
  EffectSchema.makeFilter((name: string) => !headerNameHeld(name)),
);

const headerValueSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(CUSTOM_MCP_BOUNDS.MAX_HEADER_VALUE_CHARS),
);

/** Adding a server (POST): its name, its address, and how it signs in. */
export const customMcpAddRequestSchema = EffectSchema.Union([
  EffectSchema.Struct({
    name: customMcpNameSchema,
    url: customMcpUrlSchema,
    auth: EffectSchema.Literal(CUSTOM_MCP_AUTH.NONE),
  }),
  EffectSchema.Struct({
    name: customMcpNameSchema,
    url: customMcpUrlSchema,
    auth: EffectSchema.Literal(CUSTOM_MCP_AUTH.HEADER),
    headerName: headerNameSchema,
    headerValue: headerValueSchema,
  }),
]);

export type CustomMcpAddRequest = typeof customMcpAddRequestSchema.Type;

/** What an add answers: the servers as they then stand, or why it saved nothing. */
export const customMcpAddAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    added: EffectSchema.Literal(true),
    servers: customMcpServersAnswerSchema.fields.servers,
  }),
  EffectSchema.Struct({
    added: EffectSchema.Literal(false),
    reason: literalsReadingUnknown(
      Object.values(CUSTOM_MCP_ADD_FAILURE),
      CUSTOM_MCP_ADD_FAILURE.UNREACHABLE,
    ),
  }),
]);

export type CustomMcpAddAnswer = typeof customMcpAddAnswerSchema.Type;

/** Removing a server (POST), by its name. */
export const customMcpDeleteRequestSchema = EffectSchema.Struct({ name: EffectSchema.String });
