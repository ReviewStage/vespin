/**
 * custom-servers.ts -- the member's own MCP servers as an agent's switches list them: each connected one, on unless the agent's list turns it off by name.
 *
 * An agent is handed the member's connected custom servers under their own
 * names, beside the built-in integrations, and its list of servers off
 * (`disabledServers`) turns one off by that name, as it does an
 * integration's connection. They stand only while the Custom MCP servers
 * experiment is on for the workspace the agent works in, or, where the
 * switches choose for no one workspace (every new agent's in Settings), in
 * any of the member's workspaces. A server waiting on its sign-in is handed
 * to no agent, so it has no switch; Settings › Integrations signs it in.
 */

import { signedInAccountId } from "@repo/credentials/snapshot";
import { CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import { selectExperimentInAnyWorkspace } from "@repo/host/app-state-reads";
import { EXPERIMENT } from "@repo/settings";
import { useQuery } from "@tanstack/react-query";
import { customMcpServersQuery } from "../custom-mcp-reads.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";

/** One of the member's connected servers as a switch: its name, which is its connection's, and whether the agent is handed it. */
export interface CustomServerSwitch {
  readonly name: string;
  readonly on: boolean;
}

const NONE: readonly CustomServerSwitch[] = [];

/** The member's servers as an agent's switches read them: the switches, and whether the read failed, with the way to read again. */
export interface CustomServers {
  readonly switches: readonly CustomServerSwitch[];
  /** Whether the read answered a failure, which the switches say in place of the servers; never while it is still out. */
  readonly failed: boolean;
  readonly retry: () => void;
}

const SELECT_ANYWHERE = selectExperimentInAnyWorkspace(EXPERIMENT.CUSTOM_MCP_SERVERS);

/** The member's connected servers as switches over `disabled`, for an agent in `workspaceId`, or any workspace where none is named. */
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

/** The switches a search finds: every word of the query in a server's name, whatever its case. */
export function customServersFound(
  switches: readonly CustomServerSwitch[],
  query: string,
): readonly CustomServerSwitch[] {
  const tokens = searchTokens(query);

  return switches.filter((server) => matchesTokens([server.name], tokens));
}

/** How many of the switches are on, as the section's head counts them. */
export function customServersOnWords(switches: readonly CustomServerSwitch[]): string {
  return `${switches.filter((server) => server.on).length} of ${switches.length} on`;
}
