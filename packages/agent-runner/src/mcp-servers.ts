import {
  type ClaudeCodeConfig,
  type CodexConfig,
  type CursorConfig,
  type GeminiConfig,
  RUNNER_ENV,
} from "./protocol.js";

export const MCP_SERVER = "team";

/** How long agy, or any harness, lets one call of our servers run. */
export const MCP_TOOL_TIMEOUT_SECONDS = 800;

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
    "mcpUrl" | "integrations"
  >,
): readonly McpServer[] {
  const ours: McpServer = {
    name: MCP_SERVER,
    url: config.mcpUrl,
    bearerVariable: RUNNER_ENV.BEARER,
    toolTimeoutSeconds: MCP_TOOL_TIMEOUT_SECONDS,
    startup: MCP_STARTUP.REQUIRED,
  };

  const integrations = (config.integrations ?? [])
    .filter((integration) => integration.name !== MCP_SERVER)
    .map(
      (integration): McpServer => ({
        name: integration.name,
        url: integration.url,
        bearerVariable: RUNNER_ENV.BEARER,
        toolTimeoutSeconds: MCP_TOOL_TIMEOUT_SECONDS,
        startupTimeoutSeconds: INTEGRATION_STARTUP_TIMEOUT_SECONDS,
        startup: MCP_STARTUP.BACKGROUND,
      }),
    );

  return [ours, ...integrations];
}
