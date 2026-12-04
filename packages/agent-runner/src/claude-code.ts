import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  getSessionMessages,
  type Options,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
  type SessionStore,
  startup,
} from "@anthropic-ai/claude-agent-sdk";
import { Context, Layer } from "effect";

const MCP_ON_STDIN_FIRST_VERSION = [2, 1, 326] as const;

const VERSION_PROBE_TIMEOUT_MS = 10_000;

const execFileAsync = promisify(execFile);

function isBefore(version: readonly number[], first: readonly number[]): boolean {
  const at = version.findIndex((part, index) => part !== first[index]);

  return at !== -1 && (version[at] ?? 0) < (first[at] ?? 0);
}

async function mcpServersDeliveryOf(
  executable: string | undefined,
): Promise<Options["mcpServersDelivery"]> {
  if (executable === undefined) return undefined;

  const probed = await execFileAsync(executable, ["--version"], {
    timeout: VERSION_PROBE_TIMEOUT_MS,
  }).catch(() => undefined);

  const match = probed?.stdout.match(/^(\d+)\.(\d+)\.(\d+)/);

  if (match === null || match === undefined) return undefined;

  return isBefore(match.slice(1).map(Number), MCP_ON_STDIN_FIRST_VERSION) ? "argv" : undefined;
}

export type ClaudeCodeSession = AsyncIterable<SDKMessage> &
  Pick<Query, "interrupt" | "setModel" | "applyFlagSettings" | "close">;

export interface StartedClaudeCode {
  readonly query: (prompt: AsyncIterable<SDKUserMessage>) => ClaudeCodeSession;
}

export interface ClaudeCodeService {
  readonly startup: (options: Options) => Promise<StartedClaudeCode>;
  readonly sessionChain: (
    sessionId: string,
    cwd: string,
    store: SessionStore | undefined,
  ) => Promise<readonly string[]>;
}

export class ClaudeCode extends Context.Service<ClaudeCode, ClaudeCodeService>()(
  "@repo/agent-runner/ClaudeCode",
) {}

export const claudeCodeLive: Layer.Layer<ClaudeCode> = Layer.succeed(ClaudeCode, {
  startup: async (options) => {
    const mcpServersDelivery = await mcpServersDeliveryOf(options.pathToClaudeCodeExecutable);

    return startup({
      options: mcpServersDelivery === undefined ? options : { ...options, mcpServersDelivery },
    });
  },
  sessionChain: async (sessionId, cwd, store) =>
    (
      await getSessionMessages(sessionId, {
        dir: cwd,
        includeSystemMessages: true,
        ...(store === undefined ? undefined : { sessionStore: store }),
      })
    ).map((message) => message.uuid),
});
