import { PULL_REQUEST_PART, type PullRequestPart } from "@repo/features/agent-view";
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
import type {
  AppHostRead,
  AppRepositoryPullRequestHeld,
  AppStateSnapshot,
} from "@repo/host/app-state";
import { type HeldAnswer, heldAnswer } from "@repo/host/held-read";
import type { KeptFollow } from "@repo/host/kept-now";
import { BUZZ, type OlderPages } from "@repo/ui-native";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useHostActs, useHostFollow } from "../host/host-provider.js";
import { useAppState } from "../host/use-app-state.js";
import { useHeldFirst } from "../host/use-held.js";
import { logRefused } from "../log-refused.js";
import { useStandingEffect } from "../standing-effect.js";
import { useWrite } from "../use-write.js";

const SHOWN_PARTS: readonly PullRequestPart[] = [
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

export function partIn<Part>(
  slice: AppRepositoryPullRequestHeld<Part>,
  key: PullRequestKey,
): AppHostRead<Part> | undefined {
  return slice[key.workspaceId]?.[key.repository]?.[String(key.number)];
}

export function partFollow(part: PullRequestPart, key: PullRequestKey): KeptFollow {
  const { workspaceId, repository, number } = key;

  return {
    kind: ACT_KIND.PULL_REQUESTS_PART_FOLLOW,
    key: { part, workspaceId, repository, number },
  };
}

export function usePullRequestParts(
  key: PullRequestKey,
  shown: readonly PullRequestPart[] = SHOWN_PARTS,
): PullRequestParts {
  const acts = useHostActs();
  const follow = useHostFollow();
  const { workspaceId, repository, number } = key;
  useStandingEffect(
    useCallback(() => {
      const stops = shown.map((part) =>
        follow(
          () => acts[ACT_KIND.PULL_REQUESTS_PART_FOLLOW]({ part, workspaceId, repository, number }),
          () => undefined,
        ),
      );

      return () => {
        for (const stop of stops) stop();
      };
    }, [acts, follow, workspaceId, repository, number, shown]),
  );

  const pullRequest = useHeldFirst(
    useCallback(
      (state: AppStateSnapshot) =>
        partIn(state[LIVE_READ.REPOSITORY_PULL_REQUEST], { workspaceId, repository, number }),
      [workspaceId, repository, number],
    ),
    partFollow(PULL_REQUEST_PART.PULL_REQUEST, key),
  );

  const checks = useHeldFirst(
    useCallback(
      (state: AppStateSnapshot) =>
        partIn(state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS], {
          workspaceId,
          repository,
          number,
        }),
      [workspaceId, repository, number],
    ),
    partFollow(PULL_REQUEST_PART.CHECKS, key),
  );

  const conversation = useHeldFirst(
    useCallback(
      (state: AppStateSnapshot) =>
        partIn(state[LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION], {
          workspaceId,
          repository,
          number,
        }),
      [workspaceId, repository, number],
    ),
    partFollow(PULL_REQUEST_PART.CONVERSATION, key),
  );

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
  const acts = useHostActs();
  const follow = useHostFollow();
  const { workspaceId, repository, number } = key;
  const part = PULL_REQUEST_PART.REVIEW_OPTIONS;
  useStandingEffect(
    useCallback(
      () =>
        follow(
          () => acts[ACT_KIND.PULL_REQUESTS_PART_FOLLOW]({ part, workspaceId, repository, number }),
          () => undefined,
        ),
      [acts, follow, part, workspaceId, repository, number],
    ),
  );

  const held = useHeldFirst(
    useCallback(
      (state: AppStateSnapshot) =>
        partIn(state[LIVE_READ.REPOSITORY_REVIEW_OPTIONS], { workspaceId, repository, number }),
      [workspaceId, repository, number],
    ),
    partFollow(PULL_REQUEST_PART.REVIEW_OPTIONS, key),
  );

  const read = useMemo(() => heldAnswer(held), [held]);

  const retry = useCallback(
    () =>
      void acts[ACT_KIND.PULL_REQUESTS_PART_RETRY]({ part, workspaceId, repository, number }).catch(
        logRefused("The repository's reviewers and labels read"),
      ),
    [acts, part, workspaceId, repository, number],
  );

  return { read, retry };
}

export function usePullRequestRetry(key: PullRequestKey): () => Promise<void> {
  const acts = useHostActs();
  const { workspaceId, repository, number } = key;

  return useCallback(
    () =>
      Promise.all(
        SHOWN_PARTS.map((part) =>
          acts[ACT_KIND.PULL_REQUESTS_PART_RETRY]({
            part,
            workspaceId,
            repository,
            number,
          }).catch(logRefused("A pull request's read")),
        ),
      ).then(() => undefined),
    [acts, workspaceId, repository, number],
  );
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
  const acts = useHostActs();
  const follow = useHostFollow();
  const held = useSameKeys(keys);
  useStandingEffect(
    useCallback(() => {
      const part = PULL_REQUEST_PART.PULL_REQUEST;

      const stops = held.map((key) =>
        follow(
          () => acts[ACT_KIND.PULL_REQUESTS_PART_FOLLOW]({ part, ...key }),
          () => undefined,
        ),
      );

      return () => {
        for (const stop of stops) stop();
      };
    }, [acts, follow, held]),
  );

  const slice = useAppState(
    useCallback((state: AppStateSnapshot) => state[LIVE_READ.REPOSITORY_PULL_REQUEST], []),
  );

  return useCallback(
    (key: PullRequestKey) => {
      const rows = slice === undefined ? undefined : partIn(slice, key)?.rows;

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
