/**
 * use-pull-request-chapters.ts -- a pull request's chapters as the app's screens hold them, by its workspace, its repository, and its number: their read held live while a screen shows them, Try again, and the member's own Generate.
 *
 * They are read as the panel's Pull request tab reads them
 * (`@repo/panel`'s `chapters-read.ts`): the host's follow of them
 * (`ACT_KIND.CHAPTERS_REPOSITORY_FOLLOW`), kept open while the screen is in
 * focus, lays them on the document under the workspace, the repository,
 * and the number, so any member's claim, finish, or failure draws within a
 * moment. A Generate (`ACT_KIND.CHAPTERS_REPOSITORY_GENERATE`) is a write
 * (`useWrite`): it stands as being made until it answers, the chapters it
 * answers are drawn as soon as they land and stand until the held read
 * moves, so the chapters made never give way to what was there before, and
 * a refusal says why in the failure notice. They read as a held read
 * (`useHeld`), so the chapters the phone kept from an earlier launch draw
 * at once until the service's answer replaces them.
 */

import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { CHAPTERS_FAILURE_WORDS } from "@repo/features/pull-request-chapters-shown";
import type { PullRequestChaptersAnswerView } from "@repo/features/pull-request-chapters-view";
import { PULL_REQUEST_CHAPTERS_FAILURE_KIND } from "@repo/features/pull-request-chapters-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { BUZZ } from "@repo/ui-native";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useHostActs, useHostFollow } from "../host/host-provider.js";
import { useHeld } from "../host/use-held.js";
import { useWrite } from "../use-write.js";
import type { PullRequestKey } from "./use-pull-request.js";

/** A read that failed before it ever answered, drawn as any other failed read. */
const UNANSWERED: PullRequestChaptersAnswerView = { failure: AGENT_CALL_FAILURE.UNANSWERED };

/** A pull request's chapters as a screen holds them: the read, its Try again, and the member's own Generate. */
export interface PullRequestChapters {
  /** What the read answers now, or the member's Generate's answer until the read moves; none while it has never answered. */
  readonly answer: PullRequestChaptersAnswerView | undefined;
  /** Reads them again at once, letting the member's last Generate's answer go. */
  readonly retry: () => Promise<void>;
  /** Generates them for the pull request's head now; the screen stands them as being made until it answers. */
  readonly generate: () => void;
  /** When the member's own Generate was pressed, while it is out. */
  readonly generating: number | undefined;
}

/** Says on the console an ask the host refused, which the screen draws without. */
function refused(what: string): (cause: unknown) => void {
  return (error) => console.error(`${what} did not land.`, error);
}

/**
 * The pull request's chapters, held followed while the screen is in focus
 * and let go as it leaves, as the panel's tab holds them while it shows.
 */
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

  // Note that a read that never answered and failed draws as failed; one that holds chapters, kept or live, stands as it last answered until it answers.
  const readAnswer: PullRequestChaptersAnswerView | undefined =
    heldValue(read) ?? (read.standing === HELD_STANDING.NEVER_FAILED ? UNANSWERED : undefined);

  const [generated, setGenerated] = useState<
    { readonly of: unknown; readonly answer: PullRequestChaptersAnswerView } | undefined
  >(undefined);

  const [generating, setGenerating] = useState<number | undefined>(undefined);
  // The read as last drawn, which a Generate's answer is held against once it lands.
  const latest = useRef(readAnswer);
  useEffect(() => {
    latest.current = readAnswer;
  }, [readAnswer]);
  // Note that whether a Generate is out is a ref too, because two presses in one frame both read the state as none.
  const out = useRef(false);

  const write = useWrite();

  // Note that only chapters answered are held to draw: a refused Generate says why in the failure notice, with Try again, over the read as it stands.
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

  // Note that Try again lets a Generate's answer go, because a read that answers as before keeps its identity and would leave a failed Generate drawn over it.
  const retry = useCallback(() => {
    setGenerated(undefined);

    return acts[ACT_KIND.CHAPTERS_REPOSITORY_RETRY]({ workspaceId, repository, number }).catch(
      refused("A read of the chapters"),
    );
  }, [acts, workspaceId, repository, number]);

  const answer =
    generated !== undefined && generated.of === readAnswer ? generated.answer : readAnswer;

  return { answer, retry, generate, generating };
}
