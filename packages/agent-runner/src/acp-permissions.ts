import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { AcpPermissions, AcpToolCall } from "./acp.js";
import { mcpServersOf } from "./mcp-servers.js";
import { type GeminiConfig, type GrokConfig, PERMISSION_MODE } from "./protocol.js";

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

const SHELL_SYNTAX = /[;&|<>`$(){}\\\n\r]/u;

export interface AcpCallReader {
  readonly commandOf: (call: AcpToolCall) => string | undefined;
  readonly pathsOf: (call: AcpToolCall) => readonly string[];
  readonly nameOf: (call: AcpToolCall) => string | undefined;
  readonly callsServer: (call: AcpToolCall, servers: readonly string[]) => boolean;
}

function kindOf(call: AcpToolCall): string {
  return call.kind ?? TOOL_KIND.OTHER;
}

function subjectOf(call: AcpToolCall, { commandOf, nameOf }: AcpCallReader): string {
  return commandOf(call) ?? call.title ?? nameOf(call) ?? call.toolCallId;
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

export function permissionsOf(
  config: Pick<
    GeminiConfig | GrokConfig,
    | "allowedCommands"
    | "cwd"
    | "integrations"
    | "mcpToolTimeoutSeconds"
    | "mcpUrl"
    | "permissionMode"
  >,
  reader: AcpCallReader,
): Pick<AcpPermissions, "allowed" | "allowForAgent"> {
  const mode = config.permissionMode ?? PERMISSION_MODE.FULL_ACCESS;
  const servers = mcpServersOf(config).map((server) => server.name);
  const allowedForAgent = new Map<string, Set<string>>();

  const unasked = (call: AcpToolCall): boolean => {
    const kind = kindOf(call);

    if (READING_KINDS.has(kind)) return true;

    if (reader.callsServer(call, servers)) return true;

    if (allowedForAgent.get(kind)?.has(subjectOf(call, reader)) === true) return true;
    const line = reader.commandOf(call);

    if (kind === TOOL_KIND.EXECUTE && line !== undefined) {
      return commandAllowed(line, config.allowedCommands ?? []);
    }

    if (mode !== PERMISSION_MODE.AUTO || !FILE_KINDS.has(kind)) return false;
    const paths = reader.pathsOf(call);

    return paths.length > 0 && paths.every((path) => insideCheckout(path, config.cwd));
  };

  return {
    allowed: (call) => mode === PERMISSION_MODE.FULL_ACCESS || unasked(call),
    allowForAgent: (call) => {
      const kind = kindOf(call);
      const kept = allowedForAgent.get(kind) ?? new Set<string>();
      kept.add(subjectOf(call, reader));
      allowedForAgent.set(kind, kept);
    },
  };
}
