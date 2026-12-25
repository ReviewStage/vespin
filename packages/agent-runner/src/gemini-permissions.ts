import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { Predicate } from "effect";
import type { AcpToolCall } from "./acp.js";
import { PERMISSION_MODE, type PermissionMode } from "./protocol.js";

export const PERMISSION_ANSWER = {
  ALLOW: "allow",
  ASK: "ask",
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

export interface PermissionRules {
  readonly mode: PermissionMode;
  readonly cwd: string;
  readonly servers: readonly string[];
  readonly allowedCommands: readonly (readonly string[])[];
  readonly allowedForAgent: ReadonlySet<string>;
}

function commandLineOf(call: AcpToolCall): string | undefined {
  const line = call.rawInput?.CommandLine;

  return Predicate.isString(line) ? line : undefined;
}

function kindOf(call: AcpToolCall): string {
  return call.kind ?? TOOL_KIND.OTHER;
}

export function toolNameOf(call: {
  readonly name?: string | null | undefined;
  readonly title?: string | null | undefined;
}): string | undefined {
  if (call.name !== undefined && call.name !== null) return call.name;

  return call.title?.startsWith(RUN_TITLE_PREFIX)
    ? call.title.slice(RUN_TITLE_PREFIX.length)
    : undefined;
}

const CALL_MCP_TOOL = "call_mcp_tool";

function callsOurServer(call: AcpToolCall, servers: readonly string[]): boolean {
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

function pathsOf(call: AcpToolCall): readonly string[] {
  return (call.locations ?? []).map((location) => location.path);
}

export function approvalKeyOf(call: AcpToolCall, cwd: string): string {
  const command = commandLineOf(call);

  const subject =
    command === undefined
      ? {
          title: call.title ?? call.name ?? call.toolCallId,
          name: call.name,
          server: call.rawInput?.ServerName,
          paths: pathsOf(call).map((path) => followed(resolve(cwd, path)) ?? path),
        }
      : { command };

  return JSON.stringify({ kind: kindOf(call), ...subject });
}

function touchesCheckoutAlone(call: AcpToolCall, cwd: string): boolean {
  const paths = pathsOf(call);

  return paths.length > 0 && paths.every((path) => insideCheckout(path, cwd));
}

function unasked(call: AcpToolCall, rules: PermissionRules): boolean {
  const kind = kindOf(call);

  if (READING_KINDS.has(kind)) return true;

  if (callsOurServer(call, rules.servers)) return true;

  if (rules.allowedForAgent.has(approvalKeyOf(call, rules.cwd))) return true;
  const line = commandLineOf(call);

  if (kind === TOOL_KIND.EXECUTE && line !== undefined) {
    return commandAllowed(line, rules.allowedCommands);
  }

  return rules.mode === PERMISSION_MODE.AUTO && FILE_KINDS.has(kind)
    ? touchesCheckoutAlone(call, rules.cwd)
    : false;
}

export function permissionAnswer(call: AcpToolCall, rules: PermissionRules): PermissionAnswer {
  if (rules.mode === PERMISSION_MODE.FULL_ACCESS) return PERMISSION_ANSWER.ALLOW;

  return unasked(call, rules) ? PERMISSION_ANSWER.ALLOW : PERMISSION_ANSWER.ASK;
}
