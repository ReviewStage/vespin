import type { AgentOverviewConversation } from "@repo/features/agent-wire";
import { conversationOlderBefore } from "@repo/features/pull-request-model";
import type { RepositoryPullRequestParams } from "@repo/features/pull-request-view";
import { ACT_KIND } from "@repo/host/acts";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";

export interface ConversationOlder {
  readonly load: () => void;
  readonly retry: () => void;
  readonly loading: boolean;
  readonly failed: boolean;
}

const OLDER_ASK = {
  READING: "reading",
  FAILED: "failed",
  UNLAID: "unlaid",
} as const;

type OlderAskStanding = (typeof OLDER_ASK)[keyof typeof OLDER_ASK];

interface OlderAsk {
  readonly pullRequest: RepositoryPullRequestParams;
  readonly before: string;
  readonly standing: OlderAskStanding;
}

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

export function useConversationOlder(
  pullRequest: RepositoryPullRequestParams | undefined,
  conversation: AgentOverviewConversation | undefined,
): ConversationOlder | undefined {
  const before = conversationOlderBefore(conversation);
  const [asked, setAsked] = useState<OlderAsk | undefined>(undefined);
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
