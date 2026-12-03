import {
  type ClaudeCodeConfig,
  type CodexConfig,
  type CursorConfig,
  type GeminiConfig,
  MCP_SERVER,
  RUNNER_ENV,
} from "./protocol.js";

/**
 * How long one call of our servers runs where the config names no bound:
 * a service from before it handed one (`mcpToolTimeoutSeconds`), which held
 * its MCP function to this.
 */
const UNNAMED_TOOL_TIMEOUT_SECONDS = 800;

const INTEGRATION_STARTUP_TIMEOUT_SECONDS = 20;

export const MCP_STARTUP = {
  REQUIRED: "required",
  BACKGROUND: "background",
} as const;

export type McpStartup = (typeof MCP_STARTUP)[keyof typeof MCP_STARTUP];

export interface McpServer {
  readonly name: string;
  readonly url: string;
  readonly bearerVariable: typeof RUNNER_ENV.BEARER;
  readonly toolTimeoutSeconds: number;
  readonly startupTimeoutSeconds?: number;
  readonly startup: McpStartup;
}

export function mcpServersOf(
  config: Pick<
    ClaudeCodeConfig | CodexConfig | CursorConfig | GeminiConfig,
    "mcpUrl" | "mcpToolTimeoutSeconds" | "integrations"
  >,
): readonly McpServer[] {
  const toolTimeoutSeconds = config.mcpToolTimeoutSeconds ?? UNNAMED_TOOL_TIMEOUT_SECONDS;

  const ours: McpServer = {
    name: MCP_SERVER,
    url: config.mcpUrl,
    bearerVariable: RUNNER_ENV.BEARER,
    toolTimeoutSeconds,
    startup: MCP_STARTUP.REQUIRED,
  };

  const integrations = (config.integrations ?? [])
    .filter((integration) => integration.name !== MCP_SERVER)
    .map(
      (integration): McpServer => ({
        name: integration.name,
        url: integration.url,
        bearerVariable: RUNNER_ENV.BEARER,
        toolTimeoutSeconds,
        startupTimeoutSeconds: INTEGRATION_STARTUP_TIMEOUT_SECONDS,
        startup: MCP_STARTUP.BACKGROUND,
      }),
    );

  return [ours, ...integrations];
}
