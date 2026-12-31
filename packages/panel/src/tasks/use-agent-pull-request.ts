import type { AgentPullRequestAnswerView } from "@repo/features/agent-view";
import type { AgentPullRequest, AgentPullRequestAnswer } from "@repo/features/agent-wire";
import { type NumberedAddress, pullRequestAddressOf } from "@repo/features/link-grammar";
import type { ListedPullRequest } from "@repo/features/task-wire";
import { heldValue } from "@repo/host/held-read";
import { agentPullRequestQuery, useRead } from "@repo/host/react";
import { useCallback, useMemo } from "react";
import { useShownWhileKept } from "../kept-pool.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { type DockedPullRequest, dockedPullRequests } from "./agent-model.js";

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
  const held = heldValue(useRead(agentPullRequestQuery(reads ? agentId : undefined)));

  return useMemo(() => ({ published: publishedOf(held, known) }), [held, known]);
}

const NONE_DOCKED: readonly DockedPullRequest[] = [];

export function useDockedPullRequests(
  published: AgentPullRequestAnswer | undefined,
  agentId: string,
  taskId: string | null,
): readonly DockedPullRequest[] {
  const listed = useTaskListRow(useTaskListCollections().taskPullRequests, taskId ?? undefined);

  const docked = useMemo(
    () => dockedPullRequests(published, listed?.pullRequests ?? [], agentId),
    [published, listed, agentId],
  );

  const drawn = docked.length > 1 || (published !== undefined && published.pullRequest !== null);

  return drawn ? docked : NONE_DOCKED;
}

const NO_PULL_REQUESTS: ReadonlyMap<string, AgentPullRequest> = new Map();

export function useListedPullRequests(
  listed: readonly ListedPullRequest[] | undefined,
  taskId: string | undefined,
): ReadonlyMap<string, AgentPullRequest> {
  return useMemo(() => {
    const own = (listed ?? []).filter((each) => each.taskId === taskId);

    if (own.length === 0) return NO_PULL_REQUESTS;

    return new Map(own.map((each) => [each.agentId, each.pullRequest]));
  }, [listed, taskId]);
}

export function useListedPullRequest(agentId: string): AgentPullRequest | undefined {
  return useTaskListRow(useTaskListCollections().agentPullRequests, agentId)?.pullRequest;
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
