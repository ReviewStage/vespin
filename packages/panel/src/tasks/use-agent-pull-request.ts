import type { AgentPullRequestAnswerView } from "@repo/features/agent-view";
import type { AgentPullRequest, AgentPullRequestAnswer } from "@repo/features/agent-wire";
import { type NumberedAddress, pullRequestAddressOf } from "@repo/features/link-grammar";
import { agentMarkedPullRequest } from "@repo/features/task-agents-model";
import type { ListedPullRequest } from "@repo/features/task-wire";
import { samePullRequestAddress } from "@repo/ui/tab-strip-model";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { useShownWhileKept } from "../kept-pool.js";
import { pullRequestPublishedQuery } from "../live-reads.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";

export interface AgentPublished {
  readonly published: AgentPullRequestAnswer | undefined;
}

function publishedOf(
  held: AgentPullRequestAnswerView | undefined,
  known: AgentPullRequest | undefined,
): AgentPullRequestAnswer | undefined {
  const read = held === undefined || "failure" in held ? undefined : held;

  if (read === undefined) {
    return known === undefined ? undefined : { repository: null, branch: null, pullRequest: known };
  }

  return known === undefined ? read : { ...read, pullRequest: known };
}

export function useAgentPullRequest(input: {
  agentId: string;
  shown: boolean;
  known?: AgentPullRequest | undefined;
}): AgentPublished {
  const { agentId, shown, known } = input;
  const reads = useShownWhileKept(shown);
  const held = useQuery(pullRequestPublishedQuery(reads ? agentId : undefined)).data;

  return useMemo(() => ({ published: publishedOf(held, known) }), [held, known]);
}

export type AgentPullRequestLists = ReadonlyMap<string, readonly AgentPullRequest[]>;

const NO_LISTS: AgentPullRequestLists = new Map();

const NO_PULL_REQUESTS: readonly AgentPullRequest[] = [];

export function useListedPullRequests(
  listed: readonly ListedPullRequest[] | undefined,
  taskId: string | undefined,
): AgentPullRequestLists {
  return useMemo(() => {
    const own = (listed ?? []).filter((each) => each.taskId === taskId);

    if (own.length === 0) return NO_LISTS;

    return new Map(own.map((each) => [each.agentId, each.pullRequests]));
  }, [listed, taskId]);
}

export function markedPullRequestOf(
  lists: AgentPullRequestLists,
  agentId: string,
): AgentPullRequest | undefined {
  return agentMarkedPullRequest(lists.get(agentId) ?? NO_PULL_REQUESTS);
}

export function pullRequestAt(
  pullRequests: readonly AgentPullRequest[],
  address: NumberedAddress,
): AgentPullRequest | undefined {
  return pullRequests.find((each) => {
    const at = pullRequestAddressOf(each.url);

    return at !== undefined && samePullRequestAddress(at, address);
  });
}

export function useAgentListedPullRequests(agentId: string): readonly AgentPullRequest[] {
  const { agentPullRequests } = useTaskListCollections();

  return useTaskListRow(agentPullRequests, agentId)?.pullRequests ?? NO_PULL_REQUESTS;
}

export function useAgentPullRequestAddress(): (agentId: string) => NumberedAddress | undefined {
  const { agentPullRequests } = useTaskListCollections();

  return useCallback(
    (agentId: string) => {
      const url = agentPullRequests.get(agentId)?.pullRequest.url;

      return url === undefined ? undefined : pullRequestAddressOf(url);
    },
    [agentPullRequests],
  );
}
