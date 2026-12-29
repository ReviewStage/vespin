import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { CHAPTERS_FAILURE_WORDS } from "@repo/features/pull-request-chapters-shown";
import type { PullRequestChaptersAnswerView } from "@repo/features/pull-request-chapters-view";
import { PULL_REQUEST_CHAPTERS_FAILURE_KIND } from "@repo/features/pull-request-chapters-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { BUZZ } from "@repo/ui-native";
import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useHostActs, useHostFollow } from "../host/host-provider.js";
import { useHeld } from "../host/use-held.js";
import { logRefused } from "../log-refused.js";
import { useWrite } from "../use-write.js";
import type { PullRequestKey } from "./use-pull-request.js";

const UNANSWERED: PullRequestChaptersAnswerView = { failure: AGENT_CALL_FAILURE.UNANSWERED };

export interface PullRequestChapters {
  readonly answer: PullRequestChaptersAnswerView | undefined;
  readonly retry: () => Promise<void>;
  readonly generate: () => void;
  readonly generating: number | undefined;
}

export function usePullRequestChapters(key: PullRequestKey): PullRequestChapters {
  const acts = useHostActs();
  const follow = useHostFollow();
  const { workspaceId, repository, number } = key;
  useFocusEffect(
    useCallback(
      () =>
        follow(
          () => acts[ACT_KIND.CHAPTERS_REPOSITORY_FOLLOW]({ workspaceId, repository, number }),
          () => undefined,
        ),
      [acts, follow, workspaceId, repository, number],
    ),
  );

  const read = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS][workspaceId]?.[repository]?.[
          String(number)
        ],
      [workspaceId, repository, number],
    ),
  );

  const readAnswer: PullRequestChaptersAnswerView | undefined =
    heldValue(read) ?? (read.standing === HELD_STANDING.NEVER_FAILED ? UNANSWERED : undefined);

  const [generated, setGenerated] = useState<
    | {
        readonly of: PullRequestChaptersAnswerView | undefined;
        readonly answer: PullRequestChaptersAnswerView;
      }
    | undefined
  >(undefined);

  const [generating, setGenerating] = useState<number | undefined>(undefined);
  const latest = useRef(readAnswer);
  useEffect(() => {
    latest.current = readAnswer;
  }, [readAnswer]);
  const out = useRef(false);

  const write = useWrite();

  const generate = useCallback(() => {
    if (out.current) return;
    out.current = true;
    setGenerating(Date.now());
    void write(
      () =>
        acts[ACT_KIND.CHAPTERS_REPOSITORY_GENERATE]({ workspaceId, repository, number }).then(
          (answer) => {
            if (!("failure" in answer)) setGenerated({ of: latest.current, answer });

            return answer;
          },
        ),
      {
        refused: (answer) =>
          "failure" in answer
            ? CHAPTERS_FAILURE_WORDS[PULL_REQUEST_CHAPTERS_FAILURE_KIND.UNEXPECTED]
            : undefined,
        retry: true,
        went: BUZZ.SUCCESS,
      },
    ).then(() => {
      out.current = false;
      setGenerating(undefined);
    });
  }, [acts, write, workspaceId, repository, number]);

  const retry = useCallback(() => {
    setGenerated(undefined);

    return acts[ACT_KIND.CHAPTERS_REPOSITORY_RETRY]({ workspaceId, repository, number }).catch(
      logRefused("A read of the chapters"),
    );
  }, [acts, workspaceId, repository, number]);

  const answer =
    generated !== undefined && generated.of === readAnswer ? generated.answer : readAnswer;

  return { answer, retry, generate, generating };
}
