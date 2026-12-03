import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { Predicate, Schema } from "effect";
import { AGY_FOLDER, AGY_PIN } from "./pins.js";
import { PERMISSION_MODE, type PermissionMode } from "./protocol.js";

export const PERMISSION_ANSWER = {
  ALLOW: "allow",
  ASK: "ask",
  REFUSE: "refuse",
} as const;

export type PermissionAnswer = (typeof PERMISSION_ANSWER)[keyof typeof PERMISSION_ANSWER];

const TOOL_KIND = {
  READ: "read",
  EDIT: "edit",
  DELETE: "delete",
  MOVE: "move",
  SEARCH: "search",
  EXECUTE: "execute",
  THINK: "think",
  FETCH: "fetch",
  OTHER: "other",
} as const;

const READING_KINDS: ReadonlySet<string> = new Set([
  TOOL_KIND.READ,
  TOOL_KIND.SEARCH,
  TOOL_KIND.THINK,
  TOOL_KIND.FETCH,
]);

const FILE_KINDS: ReadonlySet<string> = new Set([TOOL_KIND.EDIT, TOOL_KIND.DELETE, TOOL_KIND.MOVE]);

const MCP_TOOL_PREFIX = "mcp_";

const RUN_TITLE_PREFIX = "Run ";

const SHELL_SYNTAX = /[;&|<>`$(){}\\\n\r]/u;

const AGY_LOGIN = { FOLDER: ".gemini", FILE: AGY_PIN.LOGIN_FILES.TOKEN } as const;

const HOME_SPELLINGS = ["~", "$HOME", "{HOME}"] as const;

const HOME_PREFIX = /^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/u;

const LONGEST_PATH = 4096;

/** A `rawInput` key naming a path, as agy's tools spell them (`AbsolutePath`, `TargetFile`, `Cwd`). */
const PATH_KEY = /path|file|dir|cwd|uri/iu;

/** ACP's `ToolCallUpdate`: every field but `toolCallId` may be absent or `null`. */
export const AgyToolCallSchema = Schema.Struct({
  toolCallId: Schema.String,
  name: Schema.optionalKey(Schema.String),
  kind: Schema.optionalKey(Schema.NullOr(Schema.String)),
  title: Schema.optionalKey(Schema.NullOr(Schema.String)),
  locations: Schema.optionalKey(
    Schema.NullOr(Schema.Array(Schema.Struct({ path: Schema.String }))),
  ),
  rawInput: Schema.optionalKey(Schema.NullOr(Schema.Record(Schema.String, Schema.Json))),
});

export type AgyToolCall = typeof AgyToolCallSchema.Type;

export interface PermissionRules {
  readonly mode: PermissionMode;
  readonly cwd: string;
  readonly home: string;
  readonly servers: readonly string[];
  readonly allowedCommands: readonly (readonly string[])[];
  readonly allowedForAgent: ReadonlyMap<string, ReadonlySet<string>>;
}

function commandLineOf(call: AgyToolCall): string | undefined {
  const line = call.rawInput?.CommandLine;

  return Predicate.isString(line) ? line : undefined;
}

export function kindOf(call: AgyToolCall): string {
  return call.kind ?? TOOL_KIND.OTHER;
}

export function subjectOf(call: AgyToolCall): string {
  return commandLineOf(call) ?? call.title ?? call.name ?? call.toolCallId;
}

function toolNameOf(call: AgyToolCall): string | undefined {
  if (call.name !== undefined) return call.name;

  return call.title?.startsWith(RUN_TITLE_PREFIX)
    ? call.title.slice(RUN_TITLE_PREFIX.length)
    : undefined;
}

/** agy's tool that calls a lazily loaded MCP tool, naming its server in `ServerName` (`agy-mcp.ts`). */
const CALL_MCP_TOOL = "call_mcp_tool";

function callsOurServer(call: AgyToolCall, servers: readonly string[]): boolean {
  const tool = toolNameOf(call);

  if (tool === CALL_MCP_TOOL) {
    const server = call.rawInput?.ServerName;

    return Predicate.isString(server) && servers.includes(server);
  }

  if (tool === undefined || !tool.startsWith(MCP_TOOL_PREFIX)) return false;

  return servers.some((server) =>
    [server, server.replaceAll("-", "_")].some((name) =>
      tool.startsWith(`${MCP_TOOL_PREFIX}${name}_`),
    ),
  );
}

function commandAllowed(line: string, allowed: readonly (readonly string[])[]): boolean {
  if (SHELL_SYNTAX.test(line)) return false;
  const words = line.trim().split(/\s+/u);

  return allowed.some(
    (prefix) => prefix.length > 0 && prefix.every((word, index) => words[index] === word),
  );
}

function followed(path: string): string | undefined {
  const rest: string[] = [];
  let existing = resolve(path);

  try {
    while (lstatSync(existing, { throwIfNoEntry: false }) === undefined) {
      const parent = dirname(existing);

      if (parent === existing) break;
      rest.unshift(basename(existing));
      existing = parent;
    }

    return join(realpathSync(existing), ...rest);
  } catch {
    return undefined;
  }
}

function insideCheckout(path: string, cwd: string): boolean {
  const checkout = followed(cwd);
  const target = followed(resolve(cwd, path));

  if (checkout === undefined || target === undefined) return false;
  const within = relative(checkout, target);

  return within === "" || (!within.startsWith("..") && !isAbsolute(within));
}

function touchesCheckoutAlone(call: AgyToolCall, cwd: string): boolean {
  const paths = (call.locations ?? []).map((location) => location.path);

  return paths.length > 0 && paths.every((path) => insideCheckout(path, cwd));
}

function namesAgyLogin(line: string, home: string): boolean {
  const folders = [...HOME_SPELLINGS, resolve(home)].map((root) => `${root}/${AGY_LOGIN.FOLDER}`);

  return [...folders, AGY_LOGIN.FILE].some((name) => line.includes(name));
}

function stringsOf(value: Schema.Json): string[] {
  if (Predicate.isString(value)) return [value];

  if (Array.isArray(value)) return value.flatMap(stringsOf);

  // SAFETY: a JSON value that is an object and no array is a JSON object.
  return Predicate.isObject(value)
    ? Object.values(value as Schema.JsonObject).flatMap(stringsOf)
    : [];
}

function pathFieldsOf(value: Schema.Json): string[] {
  if (Array.isArray(value)) return value.flatMap(pathFieldsOf);

  if (!Predicate.isObject(value)) return [];

  // SAFETY: a JSON value that is an object and no array is a JSON object.
  return Object.entries(value as Schema.JsonObject).flatMap(([key, field]) =>
    PATH_KEY.test(key) ? stringsOf(field) : pathFieldsOf(field),
  );
}

function expanded(path: string, home: string): string {
  return path.replace(HOME_PREFIX, () => home);
}

/**
 * Note that we read `rawInput` only under keys naming a path, because agy's tools name their
 * path under keys of their own; an edit's body is never read, so writing a file whose words
 * name the token, even as its one line, is not refused.
 */
function pathsOf(call: AgyToolCall, home: string): string[] {
  const located = (call.locations ?? []).map((location) => location.path);

  const named = pathFieldsOf(call.rawInput ?? {}).filter(
    (each) => each !== "" && each.length <= LONGEST_PATH && !/[\n\r]/u.test(each),
  );

  return [...located, ...named].map((path) => expanded(path, home));
}

function touchesAgyLogin(call: AgyToolCall, rules: PermissionRules): boolean {
  const logins = new Set(
    Object.values(AGY_PIN.LOGIN_FILES).map((file) =>
      followed(join(rules.home, AGY_FOLDER.IN_HOME, file)),
    ),
  );

  return pathsOf(call, rules.home).some((path) => {
    const target = followed(resolve(rules.cwd, path));

    return target !== undefined && logins.has(target);
  });
}

function unasked(call: AgyToolCall, rules: PermissionRules): boolean {
  const kind = kindOf(call);

  if (READING_KINDS.has(kind)) return true;

  if (callsOurServer(call, rules.servers)) return true;

  if (rules.allowedForAgent.get(kind)?.has(subjectOf(call)) === true) return true;
  const line = commandLineOf(call);

  if (kind === TOOL_KIND.EXECUTE && line !== undefined) {
    return commandAllowed(line, rules.allowedCommands);
  }

  return rules.mode === PERMISSION_MODE.AUTO && FILE_KINDS.has(kind)
    ? touchesCheckoutAlone(call, rules.cwd)
    : false;
}

export function permissionAnswer(call: AgyToolCall, rules: PermissionRules): PermissionAnswer {
  const line = commandLineOf(call);

  if (line !== undefined && namesAgyLogin(line, rules.home)) return PERMISSION_ANSWER.REFUSE;

  if (touchesAgyLogin(call, rules)) return PERMISSION_ANSWER.REFUSE;

  if (rules.mode === PERMISSION_MODE.FULL_ACCESS) return PERMISSION_ANSWER.ALLOW;

  return unasked(call, rules) ? PERMISSION_ANSWER.ALLOW : PERMISSION_ANSWER.ASK;
}
