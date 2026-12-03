/**
 * use-conversation-older.ts -- the page of a pull request's conversation older than the entries a Pull request tab draws, asked for as the reader nears the conversation's top.
 *
 * Under Instant surfaces the host holds a conversation in pages, each entry
 * by its id, and lays an older page below the entries drawn, so none of them
 * moves (`PULL_REQUESTS_CONVERSATION_OLDER`). It is asked below the oldest
 * entry drawn while GitHub holds earlier ones (`conversationOlderBefore`),
 * once for each entry it is asked below while the entries begin there: a
 * page that landed stands asked until the entries it was laid below move,
 * a failed one is asked again on Try again alone, and one the host laid
 * nothing of, as where nothing pageable stands below or the experiment went
 * off, offers none, so the tab links the earlier entries on GitHub as with
 * entries that carry no ids. Note that an ask is let go as the entry the
 * entries begin at moves, so a whole newest page that brings the same first
 * entry back asks its older page anew.
 */

import type { AgentOverviewConversation } from "@repo/features/agent-wire";
import { conversationOlderBefore } from "@repo/features/pull-request-model";
import type { RepositoryPullRequestParams } from "@repo/features/pull-request-view";
import { ACT_KIND } from "@repo/host/acts";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";

/** The older page of a conversation as the tab draws its ask. */
export interface ConversationOlder {
  /** Asks the page, unless it was asked below the same entry already. */
  readonly load: () => void;
  /** Asks the page again once its ask failed, as Try again does. */
  readonly retry: () => void;
  /** Whether the page is out, or landed and not yet drawn. */
  readonly loading: boolean;
  /** Whether the last ask below the oldest entry drawn failed. */
  readonly failed: boolean;
}

/** Where an ask of the older page stands. */
const OLDER_ASK = {
  READING: "reading",
  FAILED: "failed",
  UNLAID: "unlaid",
} as const;

type OlderAskStanding = (typeof OLDER_ASK)[keyof typeof OLDER_ASK];

/** One ask of the older page: the pull request, the entry it was read below, and where it stands. */
interface OlderAsk {
  readonly pullRequest: RepositoryPullRequestParams;
  readonly before: string;
  readonly standing: OlderAskStanding;
}

/** Whether `ask` was read below `before` of the pull request named. */
function askedAt(
  ask: OlderAsk | undefined,
  pullRequest: RepositoryPullRequestParams | undefined,
  before: string | undefined,
): ask is OlderAsk {
  return (
    ask !== undefined &&
    pullRequest !== undefined &&
    ask.before === before &&
    ask.pullRequest.workspaceId === pullRequest.workspaceId &&
    ask.pullRequest.repository === pullRequest.repository &&
    ask.pullRequest.number === pullRequest.number
  );
}

/** The older page of `pullRequest`'s `conversation`, as drawn; none where it offers none. */
export function useConversationOlder(
  pullRequest: RepositoryPullRequestParams | undefined,
  conversation: AgentOverviewConversation | undefined,
): ConversationOlder | undefined {
  const before = conversationOlderBefore(conversation);
  const [asked, setAsked] = useState<OlderAsk | undefined>(undefined);
  // The ask standing, read by a press in the same tick as another, before the state that holds it is drawn.
  const out = useRef<OlderAsk | undefined>(undefined);
  const { mutateAsync: send } = useMutation(actMutation(ACT_KIND.PULL_REQUESTS_CONVERSATION_OLDER));
  const workspaceId = pullRequest?.workspaceId;
  const repository = pullRequest?.repository;
  const number = pullRequest?.number;

  const ask = useCallback(
    (again: boolean) => {
      if (workspaceId === undefined || repository === undefined || number === undefined) return;

      if (before === undefined) return;
      const named = { workspaceId, repository, number };
      const held = out.current;

      if (askedAt(held, named, before) && (held.standing !== OLDER_ASK.FAILED || !again)) return;
      const asking: OlderAsk = { pullRequest: named, before, standing: OLDER_ASK.READING };
      out.current = asking;
      setAsked(asking);

      const settle = (standing: OlderAskStanding) => {
        if (out.current !== asking) return;
        const next = { ...asking, standing };
        out.current = next;
        setAsked(next);
      };

      // Note that a page that landed stands asked until the entries it was laid below move, which lets the ask go.
      send({ ...named, before }).then(
        (answer) => {
          if ("failure" in answer) settle(OLDER_ASK.FAILED);
          else if (!answer.landed) settle(OLDER_ASK.UNLAID);
        },
        () => settle(OLDER_ASK.FAILED),
      );
    },
    [send, workspaceId, repository, number, before],
  );

  // Note that an ask is let go once the entries no longer begin where it was read, so a page brought back to the same first entry is asked anew.
  useEffect(() => {
    const named =
      workspaceId === undefined || repository === undefined || number === undefined
        ? undefined
        : { workspaceId, repository, number };

    if (out.current === undefined || askedAt(out.current, named, before)) return;
    out.current = undefined;
    setAsked(undefined);
  }, [workspaceId, repository, number, before]);

  const load = useCallback(() => ask(false), [ask]);
  const retry = useCallback(() => ask(true), [ask]);
  const here = askedAt(asked, pullRequest, before) ? asked : undefined;

  if (pullRequest === undefined || before === undefined) return undefined;

  if (here?.standing === OLDER_ASK.UNLAID) return undefined;

  return {
    load,
    retry,
    loading: here?.standing === OLDER_ASK.READING,
    failed: here?.standing === OLDER_ASK.FAILED,
  };
}
