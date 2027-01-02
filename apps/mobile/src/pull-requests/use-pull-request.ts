import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import type {
  AgentOverviewConversation,
  AgentOverviewPullRequest,
} from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  conversationOlderBefore,
  PULL_REQUEST_WRITE_WORDS,
  pullRequestWriteWords,
} from "@repo/features/pull-request-model";
import type {
  RepositoryOverviewChecksAnswerView,
  RepositoryOverviewConversationAnswerView,
  RepositoryOverviewPullRequestAnswerView,
  RepositoryPullRequestParams,
  RepositoryReviewOptionsAnswerView,
} from "@repo/features/pull-request-view";
import {
  isReactionRequest,
  type PullRequestAction,
  type PullRequestActionRequest,
} from "@repo/features/pull-request-write-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { type HeldAnswer, heldAnswer } from "@repo/host/held-read";
import {
  pullRequestChecksQuery,
  pullRequestConversationQuery,
  pullRequestQuery,
  reviewOptionsQuery,
  useAppState,
  useFollowHold,
  useHostActs,
  useRead,
  useReadAgain,
  useTransportLiveRead,
} from "@repo/host/react";
import { BUZZ, type OlderPages } from "@repo/ui-native";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { logRefused } from "../log-refused.js";
import { useStandingEffect } from "../standing-effect.js";
import { useWrite } from "../use-write.js";

const PART_QUERY = {
  [PULL_REQUEST_PART.PULL_REQUEST]: pullRequestQuery,
  [PULL_REQUEST_PART.CHECKS]: pullRequestChecksQuery,
  [PULL_REQUEST_PART.CONVERSATION]: pullRequestConversationQuery,
} as const;

type ShownPart = keyof typeof PART_QUERY;

const SHOWN_PARTS: readonly ShownPart[] = [
  PULL_REQUEST_PART.PULL_REQUEST,
  PULL_REQUEST_PART.CHECKS,
  PULL_REQUEST_PART.CONVERSATION,
];

export type PullRequestKey = RepositoryPullRequestParams;

export interface PullRequestParts {
  readonly pullRequest: HeldAnswer<RepositoryOverviewPullRequestAnswerView>;
  readonly checks: HeldAnswer<RepositoryOverviewChecksAnswerView>;
  readonly conversation: HeldAnswer<RepositoryOverviewConversationAnswerView>;
}

export function usePullRequestParts(
  key: PullRequestKey,
  shown: readonly ShownPart[] = SHOWN_PARTS,
): PullRequestParts {
  const hold = useFollowHold();
  const { workspaceId, repository, number } = key;
  useStandingEffect(
    useCallback(() => {
      const stops = shown.map((part) =>
        hold(PART_QUERY[part]({ workspaceId, repository, number })),
      );

      return () => {
        for (const stop of stops) stop();
      };
    }, [hold, workspaceId, repository, number, shown]),
  );

  const pullRequest = useRead(pullRequestQuery(key, { rests: true }));
  const checks = useRead(pullRequestChecksQuery(key, { rests: true }));
  const conversation = useRead(pullRequestConversationQuery(key, { rests: true }));

  return useMemo(
    () => ({
      pullRequest: heldAnswer(pullRequest),
      checks: heldAnswer(checks),
      conversation: heldAnswer(conversation),
    }),
    [pullRequest, checks, conversation],
  );
}

export interface ReviewOptions {
  readonly read: HeldAnswer<RepositoryReviewOptionsAnswerView>;
  readonly retry: () => void;
}

export function useReviewOptions(key: PullRequestKey): ReviewOptions {
  const hold = useFollowHold();
  const { workspaceId, repository, number } = key;
  useStandingEffect(
    useCallback(
      () => hold(reviewOptionsQuery({ workspaceId, repository, number })),
      [hold, workspaceId, repository, number],
    ),
  );

  const { held, retry: readAgain } = useTransportLiveRead(reviewOptionsQuery(key, { rests: true }));
  const read = useMemo(() => heldAnswer(held), [held]);
  const retry = useCallback(() => void readAgain(), [readAgain]);

  return { read, retry };
}

export function usePullRequestRetry(key: PullRequestKey): () => Promise<void> {
  const readAgain = useReadAgain();
  const { workspaceId, repository, number } = key;

  return useCallback(async () => {
    const asked = { workspaceId, repository, number };

    await Promise.all(
      [
        readAgain(pullRequestQuery(asked)),
        readAgain(pullRequestChecksQuery(asked)),
        readAgain(pullRequestConversationQuery(asked)),
      ].map((read) => read.catch(logRefused("A pull request's read"))),
    );
  }, [readAgain, workspaceId, repository, number]);
}

interface WriteNote {
  readonly words: string;
  readonly said?: string | undefined;
}

export interface PullRequestWrites {
  readonly pending: PullRequestAction | undefined;
  readonly note: WriteNote | undefined;
  readonly write: (request: PullRequestActionRequest) => Promise<boolean>;
}

export function usePullRequestWrites(key: PullRequestKey): PullRequestWrites {
  const acts = useHostActs();
  const retry = usePullRequestRetry(key);
  const { workspaceId, repository, number } = key;
  const [pending, setPending] = useState<PullRequestAction | undefined>(undefined);
  const [note, setNote] = useState<WriteNote | undefined>(undefined);
  const out = useRef(false);
  const write = useWrite();

  const change = useCallback(
    async (request: PullRequestActionRequest) => {
      const waits = !isReactionRequest(request);

      if (waits) {
        if (out.current) return false;
        out.current = true;
        setPending(request.action);
      }

      setNote(undefined);

      try {
        let said: WriteNote | undefined;

        return await write(
          async () => {
            const answer = await acts[ACT_KIND.PULL_REQUESTS_ACTION]({
              workspaceId,
              repository,
              number,
              request,
            });

            if (!("failure" in answer)) await retry();
            said = pullRequestWriteWords(answer);

            return answer;
          },
          {
            refused: () => said?.words,
            unanswered: PULL_REQUEST_WRITE_WORDS.UNREACHED,
            inPlace: (words) => setNote(said ?? { words }),
            went: BUZZ.SUCCESS,
          },
        );
      } finally {
        if (waits) {
          out.current = false;
          setPending(undefined);
        }
      }
    },
    [acts, write, retry, workspaceId, repository, number],
  );

  return { pending, note, write: change };
}

function useSameKeys(keys: readonly PullRequestKey[]): readonly PullRequestKey[] {
  const [held, setHeld] = useState(keys);

  const same =
    held.length === keys.length &&
    held.every(
      (key, index) =>
        keys[index]?.workspaceId === key.workspaceId &&
        keys[index]?.repository === key.repository &&
        keys[index]?.number === key.number,
    );

  if (same) return held;
  setHeld(keys);

  return keys;
}

export function usePullRequestsRead(
  keys: readonly PullRequestKey[],
): (key: PullRequestKey) => AgentOverviewPullRequest | undefined {
  const hold = useFollowHold();
  const held = useSameKeys(keys);
  useStandingEffect(
    useCallback(() => {
      const stops = held.map((key) => hold(pullRequestQuery(key)));

      return () => {
        for (const stop of stops) stop();
      };
    }, [hold, held]),
  );

  const slice = useAppState(
    useCallback((state: AppStateSnapshot) => state[LIVE_READ.REPOSITORY_PULL_REQUEST], []),
  );

  return useCallback(
    ({ workspaceId, repository, number }: PullRequestKey) => {
      const rows = slice?.[workspaceId]?.[repository]?.[String(number)]?.rows;

      return rows === undefined || "failure" in rows ? undefined : (rows.pullRequest ?? undefined);
    },
    [slice],
  );
}

const OLDER_ASK = {
  READING: "reading",
  FAILED: "failed",
  UNLAID: "unlaid",
} as const;

type OlderAskStanding = (typeof OLDER_ASK)[keyof typeof OLDER_ASK];

interface OlderAsk {
  readonly before: string;
  readonly standing: OlderAskStanding;
}

export function useConversationOlderPages(
  key: PullRequestKey,
  conversation: AgentOverviewConversation | undefined,
): OlderPages | undefined {
  const acts = useHostActs();
  const { workspaceId, repository, number } = key;
  const before = conversationOlderBefore(conversation);
  const [asked, setAsked] = useState<OlderAsk | undefined>(undefined);
  const out = useRef<OlderAsk | undefined>(undefined);

  const read = useCallback(
    (again: boolean) => {
      if (before === undefined) return;
      const held = out.current;

      if (held?.before === before && (held.standing !== OLDER_ASK.FAILED || !again)) return;
      const asking: OlderAsk = { before, standing: OLDER_ASK.READING };
      out.current = asking;
      setAsked(asking);

      const settle = (standing: OlderAskStanding) => {
        if (out.current !== asking) return;
        const next = { ...asking, standing };
        out.current = next;
        setAsked(next);
      };

      acts[ACT_KIND.PULL_REQUESTS_CONVERSATION_OLDER]({
        workspaceId,
        repository,
        number,
        before,
      }).then(
        (answer) => {
          if ("failure" in answer) settle(OLDER_ASK.FAILED);
          else if (!answer.landed) settle(OLDER_ASK.UNLAID);
        },
        (cause: unknown) => {
          logRefused("An older page of the pull request's conversation")(cause);
          settle(OLDER_ASK.FAILED);
        },
      );
    },
    [acts, workspaceId, repository, number, before],
  );

  useEffect(() => {
    if (out.current === undefined || out.current.before === before) return;
    out.current = undefined;
    setAsked(undefined);
  }, [before]);

  const here = asked?.before === before ? asked : undefined;

  if (before === undefined || here?.standing === OLDER_ASK.UNLAID) return undefined;

  return {
    reading: here?.standing === OLDER_ASK.READING,
    failed: here?.standing === OLDER_ASK.FAILED,
    onRead: () => read(false),
    onRetry: () => read(true),
  };
}
