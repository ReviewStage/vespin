import { signedInAccountId } from "@repo/credentials/snapshot";
import { CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { selectExperimentInAnyWorkspace } from "@repo/host/app-state-reads";
import { EXPERIMENT } from "@repo/settings";
import { useQuery } from "@tanstack/react-query";
import { customMcpServersQuery } from "../custom-mcp-reads.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";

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

const SELECT_ANYWHERE = selectExperimentInAnyWorkspace(EXPERIMENT.CUSTOM_MCP_SERVERS);

export function useCustomServers(
  workspaceId: string | undefined,
  disabled: readonly string[],
): CustomServers {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));
  const anywhere = useAppStateSlice(SELECT_ANYWHERE) === true;
  const here = useWorkspaceExperiment(workspaceId, EXPERIMENT.CUSTOM_MCP_SERVERS);
  const on = workspaceId === undefined ? anywhere : here;

  const read = useQuery({
    ...customMcpServersQuery(accountId),
    enabled: on && accountId !== undefined,
  });

  const answer = read.data;
  const retry = () => void read.refetch();

  if (!on) return { switches: NONE, failed: false, retry };

  if (read.isError || (answer !== undefined && "failure" in answer)) {
    return { switches: NONE, failed: !read.isFetching, retry };
  }

  const switches =
    answer?.servers
      .filter((server) => server.status === CUSTOM_MCP_STATUS.CONNECTED)
      .map((server) => ({ name: server.name, on: !disabled.includes(server.name) })) ?? NONE;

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
