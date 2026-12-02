import type { AgentMessagesParams, AgentPageAnswerView } from "@repo/features/agent-view";
import type { FailureFacts } from "@repo/features/failure-facts";
import type { NumberedAddress } from "@repo/features/link-grammar";
import type {
  RepositoryChangesAnswerView,
  RepositoryPullRequestParams,
} from "@repo/features/pull-request-view";
import type { TasksSkillsParams } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { queryOptions, skipToken } from "@tanstack/react-query";
import { actFailureFacts, askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";

export function agentPageQueryOptions(agentId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_PAGE, agentId],
    queryFn: () => askAct(ACT_KIND.AGENTS_PAGE, { agentId }),
    retry: false,
  });
}

export function agentPageFailure(read: {
  readonly data: AgentPageAnswerView | undefined;
  readonly error: unknown;
}): FailureFacts | undefined {
  if (read.data !== undefined && "failure" in read.data) return read.data.cause;

  return actFailureFacts(read.error);
}

export function inboxItemHomeQueryOptions(itemId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.INBOX_ITEM_HOME, itemId],
    queryFn: () => askAct(ACT_KIND.AGENTS_INBOX_ITEM_HOME, { itemId }),
    retry: false,
  });
}

export function taskByNumberQueryOptions(workspace: string, number: number) {
  return queryOptions({
    queryKey: [QUERY_ROOT.TASK_BY_NUMBER, workspace, number],
    queryFn: () => askAct(ACT_KIND.TASKS_FIND, { workspace, number }),
    retry: false,
  });
}

export function agentMessagesQueryOptions(params: AgentMessagesParams) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_MESSAGES, params.agentId, params.callId ?? null, params.after],
    queryFn: () => askAct(ACT_KIND.AGENTS_MESSAGES, params),
    retry: false,
  });
}

export function repositorySkillsQueryOptions(params: TasksSkillsParams) {
  return queryOptions({
    queryKey:
      "taskId" in params
        ? [QUERY_ROOT.REPOSITORY_SKILLS, params.taskId, null, null]
        : [QUERY_ROOT.REPOSITORY_SKILLS, null, params.workspaceId, params.repository ?? null],
    queryFn: () => askAct(ACT_KIND.TASKS_SKILLS, params),
    retry: false,
  });
}

export class ChangesFailed extends Error {
  readonly answer: Extract<RepositoryChangesAnswerView, { readonly failure: unknown }>;

  constructor(answer: Extract<RepositoryChangesAnswerView, { readonly failure: unknown }>) {
    super("The service did not carry this read of the changes.");
    this.answer = answer;
  }
}

function landedChanges(answer: RepositoryChangesAnswerView) {
  if ("failure" in answer) throw new ChangesFailed(answer);

  return answer;
}

export function agentTurnChangesQueryOptions(agentId: string, messageId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_TURN_CHANGES, agentId, messageId],
    queryFn: () => askAct(ACT_KIND.AGENTS_TURN_CHANGES, { agentId, messageId }),
    staleTime: (query) =>
      query.state.data !== undefined && "files" in query.state.data ? Number.POSITIVE_INFINITY : 0,
    retry: false,
  });
}

function pullRequestChangesKey(pullRequest: NumberedAddress) {
  return [
    QUERY_ROOT.PULL_REQUEST_CHANGES,
    pullRequest.repository.toLowerCase(),
    pullRequest.number,
  ];
}

export function pullRequestChangesQueryOptions(pullRequest: RepositoryPullRequestParams) {
  const { workspaceId, repository, number } = pullRequest;

  return queryOptions({
    queryKey: pullRequestChangesKey(pullRequest),
    queryFn: () =>
      askAct(ACT_KIND.PULL_REQUESTS_CHANGES, { workspaceId, repository, number }).then(
        landedChanges,
      ),
    staleTime: Number.POSITIVE_INFINITY,
    structuralSharing: false,
    retry: false,
  });
}

export function heldChangesQueryOptions(pullRequest: NumberedAddress) {
  return queryOptions<ReturnType<typeof landedChanges>>({
    queryKey: pullRequestChangesKey(pullRequest),
    queryFn: skipToken,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}
