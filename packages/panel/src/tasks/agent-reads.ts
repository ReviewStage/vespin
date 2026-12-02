/**
 * agent-reads.ts -- the one-off reads of an agent, an Inbox item, a task by its number, a transcript's page, a repository's skills, and a sandbox's terminals, each asked as a reader acts.
 *
 * Each is a `queryOptions` factory keyed by its root and the ids it reads by,
 * its `queryFn` the act. These reads are asked inside a handler or as a list
 * opens, so they go through `queryClient.fetchQuery` on the factory: every
 * ask reads afresh (`staleTime` 0), while asks made at once share one read,
 * and a failure is answered at once, never tried again on its own.
 */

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

/** One agent by its id alone, as its own address or a row naming it reads it. */
export function agentPageQueryOptions(agentId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_PAGE, agentId],
    queryFn: () => askAct(ACT_KIND.AGENTS_PAGE, { agentId }),
    retry: false,
  });
}

/**
 * What failed beneath a failed read of one agent by its id, as the host
 * named it: the facts its failed answer carries, or its act's refusal's;
 * none where the host named none. A read the network cut off is reported
 * under them (`readFailedShown`), so it opens no issue.
 */
export function agentPageFailure(read: {
  readonly data: AgentPageAnswerView | undefined;
  readonly error: unknown;
}): FailureFacts | undefined {
  if (read.data !== undefined && "failure" in read.data) return read.data.cause;

  return actFailureFacts(read.error);
}

/** Where an Inbox item stands, as a link to it opens it. */
export function inboxItemHomeQueryOptions(itemId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.INBOX_ITEM_HOME, itemId],
    queryFn: () => askAct(ACT_KIND.AGENTS_INBOX_ITEM_HOME, { itemId }),
    retry: false,
  });
}

/** The task a workspace's number names, as an app link naming it by number opens it. */
export function taskByNumberQueryOptions(workspace: string, number: number) {
  return queryOptions({
    queryKey: [QUERY_ROOT.TASK_BY_NUMBER, workspace, number],
    queryFn: () => askAct(ACT_KIND.TASKS_FIND, { workspace, number }),
    retry: false,
  });
}

/** One page of a transcript past its cursor, as Copy transcript reads it page by page. */
export function agentMessagesQueryOptions(params: AgentMessagesParams) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_MESSAGES, params.agentId, params.callId ?? null, params.after],
    queryFn: () => askAct(ACT_KIND.AGENTS_MESSAGES, params),
    retry: false,
  });
}

/** A repository's skills, by the plan that names it, or by a workspace and the repository where an agent stands on no task. */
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

/** A pull request's changes the service did not carry, as their query's error, carrying the answer it gave. */
export class ChangesFailed extends Error {
  readonly answer: Extract<RepositoryChangesAnswerView, { readonly failure: unknown }>;

  constructor(answer: Extract<RepositoryChangesAnswerView, { readonly failure: unknown }>) {
    super("The service did not carry this read of the changes.");
    this.answer = answer;
  }
}

/** A pull request's changes as read, a failure thrown as `ChangesFailed`. */
function landedChanges(answer: RepositoryChangesAnswerView) {
  if ("failure" in answer) throw new ChangesFailed(answer);

  return answer;
}

/**
 * The files one of an agent's turns changed, read on its machine between the
 * checkouts its runner recorded, as the turn's Changes tab is first shown and
 * on Retry; a refusal stands as the answer, which the tab says by name. The
 * files, once read, stand for the window's life, since nothing changes a
 * turn's diff but the next turn's; a refusal is read again as the tab is next
 * shown, since the Mac may be back or the snapshot there by then.
 */
export function agentTurnChangesQueryOptions(agentId: string, messageId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.AGENT_TURN_CHANGES, agentId, messageId],
    queryFn: () => askAct(ACT_KIND.AGENTS_TURN_CHANGES, { agentId, messageId }),
    staleTime: (query) =>
      query.state.data !== undefined && "files" in query.state.data ? Number.POSITIVE_INFINITY : 0,
    retry: false,
  });
}

/** The key a pull request's changed files are kept under: its repository, whatever the case it is spelled in, and its number, since its files are the same whichever workspace reads them. */
function pullRequestChangesKey(pullRequest: NumberedAddress) {
  return [
    QUERY_ROOT.PULL_REQUEST_CHANGES,
    pullRequest.repository.toLowerCase(),
    pullRequest.number,
  ];
}

/**
 * A pull request's changed files, read through the workspace given by its
 * repository and number. Its Pull request tab reads them as Files changed
 * or Chapters is first shown, as its head moves, and on Refresh, so the
 * query is read on those asks alone; a failure stands as the query's error,
 * the changes last read standing beside it.
 */
export function pullRequestChangesQueryOptions(pullRequest: RepositoryPullRequestParams) {
  const { workspaceId, repository, number } = pullRequest;

  return queryOptions({
    queryKey: pullRequestChangesKey(pullRequest),
    queryFn: () =>
      askAct(ACT_KIND.PULL_REQUESTS_CHANGES, { workspaceId, repository, number }).then(
        landedChanges,
      ),
    staleTime: Number.POSITIVE_INFINITY,
    // Note that each answer is its own, an answer alike to the last included, since the tab reads the
    // marks again with every answer and lets go of a file read whole for the one before.
    structuralSharing: false,
    retry: false,
  });
}

/** A pull request's changed files as its Pull request tab last read them, read nowhere but there (`skipToken`). */
export function heldChangesQueryOptions(pullRequest: NumberedAddress) {
  return queryOptions<ReturnType<typeof landedChanges>>({
    queryKey: pullRequestChangesKey(pullRequest),
    queryFn: skipToken,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}
