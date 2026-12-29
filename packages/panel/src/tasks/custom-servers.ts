import { CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { customMcpServersQuery, useLiveRead } from "../live-reads.js";

export interface CustomServerSwitch {
  readonly name: string;
  readonly on: boolean;
}

const NONE: readonly CustomServerSwitch[] = [];

export interface CustomServers {
  readonly switches: readonly CustomServerSwitch[];
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useCustomServers(
  workspaceId: string | undefined,
  disabled: readonly string[],
): CustomServers {
  const { held, retry, retrying } = useLiveRead(customMcpServersQuery(workspaceId));

  if (held.standing === HELD_STANDING.NEVER_FAILED) {
    return { switches: NONE, failed: !retrying, retry };
  }

  const answer = heldValue(held);

  const switches =
    answer !== undefined
      ? answer.servers
          .filter((server) => server.status === CUSTOM_MCP_STATUS.CONNECTED)
          .map((server) => ({ name: server.name, on: !disabled.includes(server.name) }))
      : NONE;

  return { switches, failed: false, retry };
}

export function customServersFound(
  switches: readonly CustomServerSwitch[],
  query: string,
): readonly CustomServerSwitch[] {
  const tokens = searchTokens(query);

  return switches.filter((server) => matchesTokens([server.name], tokens));
}

export function customServersOnWords(switches: readonly CustomServerSwitch[]): string {
  return `${switches.filter((server) => server.on).length} of ${switches.length} on`;
}
