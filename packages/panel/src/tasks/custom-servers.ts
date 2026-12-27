import { signedInAccountId } from "@repo/credentials/snapshot";
import { CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import { readFailed } from "@repo/features/read-failed";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { useQuery } from "@tanstack/react-query";
import { customMcpServersQuery } from "../custom-mcp-reads.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";

export interface CustomServerSwitch {
  readonly name: string;
  readonly on: boolean;
}

const NONE: readonly CustomServerSwitch[] = [];

const SERVERS_FRESH_MS = 30_000;

export interface CustomServers {
  readonly switches: readonly CustomServerSwitch[];
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useCustomServers(
  workspaceId: string | undefined,
  disabled: readonly string[],
): CustomServers {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));

  const read = useQuery({
    ...customMcpServersQuery(accountId, workspaceId),
    enabled: accountId !== undefined && workspaceId !== undefined,
    staleTime: SERVERS_FRESH_MS,
    refetchOnWindowFocus: "always",
  });

  const answer = read.data;
  const retry = () => void read.refetch();

  if (readFailed(read)) {
    return { switches: NONE, failed: !read.isFetching, retry };
  }

  const switches =
    answer !== undefined && "servers" in answer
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
