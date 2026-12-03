/**
 * use-conversation-older.ts -- the page of a pull request's conversation older than the entries a Pull request tab draws, asked for as the reader nears the conversation's top.
 *
 * Under Instant surfaces the host holds a conversation in pages, each entry
 * by its id, and lays an older page below the entries drawn, so none of them
 * moves (`PULL_REQUESTS_CONVERSATION_OLDER`). It is asked below the oldest
 * entry drawn while GitHub holds earlier ones, once for each entry it is
 * asked below, so a page the host laid nothing of, as where the entry it was
 * asked below was deleted, is not asked again until the entries move; a
 * failed ask is asked again on Try again alone. Note that entries with no
 * ids, as with Instant surfaces off, offer none, and the tab links the
 * earlier entries on GitHub as before.
 */

import type { AgentOverviewConversation } from "@repo/features/agent-wire";
import { conversationOlderBefore } from "@repo/features/pull-request-model";
import type {
  RepositoryConversationOlderParams,
  RepositoryPullRequestParams,
} from "@repo/features/pull-request-view";
import { ACT_KIND } from "@repo/host/acts";
import { useMutation } from "@tanstack/react-query";
import { useCallback } from "react";
import { askAct } from "../act.js";

/** The older page of a conversation as the tab draws its ask. */
export interface ConversationOlder {
  /** Asks the page, unless it was asked below the same entry already. */
  readonly load: () => void;
  /** Asks the page again, as Try again does. */
  readonly retry: () => void;
  /** Whether the page is out, or landed and not yet drawn. */
  readonly loading: boolean;
  /** Whether the last ask below the oldest entry drawn failed. */
  readonly failed: boolean;
}

/** Whether two asks name the same pull request. */
function samePullRequest(one: RepositoryPullRequestParams, other: RepositoryPullRequestParams) {
  return (
    one.workspaceId === other.workspaceId &&
    one.repository === other.repository &&
    one.number === other.number
  );
}

/** The older page of `pullRequest`'s `conversation`, as drawn; none where it offers none. */
export function useConversationOlder(
  pullRequest: RepositoryPullRequestParams | undefined,
  conversation: AgentOverviewConversation | undefined,
): ConversationOlder | undefined {
  const before = conversationOlderBefore(conversation);

  const read = useMutation({
    mutationFn: (params: RepositoryConversationOlderParams) =>
      askAct(ACT_KIND.PULL_REQUESTS_CONVERSATION_OLDER, params),
  });

  const { mutate, variables, data } = read;

  // Note that only this pull request's ask, below the entry the conversation still begins at, stands for it: one a page laid since passed says nothing here.
  const askedHere =
    pullRequest !== undefined &&
    variables !== undefined &&
    samePullRequest(variables, pullRequest) &&
    variables.before === before;

  const failedAnswer = data !== undefined && "failure" in data;

  const loading =
    askedHere && (read.isPending || (data !== undefined && !failedAnswer && data.landed));

  const failed = askedHere && (read.isError || failedAnswer);

  const workspaceId = pullRequest?.workspaceId;
  const repository = pullRequest?.repository;
  const number = pullRequest?.number;

  const retry = useCallback(() => {
    if (workspaceId === undefined || repository === undefined || number === undefined) return;

    if (before !== undefined) mutate({ workspaceId, repository, number, before });
  }, [mutate, workspaceId, repository, number, before]);

  const load = useCallback(() => {
    if (!askedHere) retry();
  }, [askedHere, retry]);

  return pullRequest === undefined || before === undefined
    ? undefined
    : { load, retry, loading, failed };
}
