/**
 * use-pull-request.ts -- one pull request as the app's screens read and change it, by its workspace, its repository, and its number: its three parts held live while a screen shows it, Try again, and the changes a member makes to it on GitHub.
 *
 * A pull request is read as the panel's Pull request tab reads it
 * (`@repo/panel`'s `live-reads.ts`): each part's follow
 * (`ACT_KIND.PULL_REQUESTS_PART_FOLLOW`), the pull request itself, its
 * checks, and its conversation, kept open on the host while the screen is
 * in focus and opened again as it breaks (`@repo/host/follow-stream`), and
 * the host lays each part it reads on the document, under the workspace, the
 * repository, and the number, and asks it again as GitHub says the pull
 * request moved, whoever opened it, so the screen stays current with nothing
 * of its own. A change is the panel's act too
 * (`ACT_KIND.PULL_REQUESTS_ACTION`), made on GitHub as the
 * member; once GitHub answered, the parts are asked again and the change
 * stays out until they land, so the screen never draws the pull request as
 * it stood before its change. Each part reads as a held read (`useHeld`,
 * `heldAnswer`): the pull request, its checks, and its conversation as the
 * phone kept them from an earlier launch, drawn at once, until the service's
 * answer replaces them in place.
 */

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
import type {
  PullRequestAction,
  PullRequestActionRequest,
} from "@repo/features/pull-request-write-wire";
import { ACT_KIND } from "@repo/host/acts";
import type {
  AppHostRead,
  AppRepositoryPullRequestHeld,
  AppStateSnapshot,
} from "@repo/host/app-state";
import { type HeldAnswer, heldAnswer } from "@repo/host/held-read";
import { BUZZ, type OlderPages } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs, useHostFollow } from "../host/host-provider.js";
import { useHeld } from "../host/use-held.js";
import { useWrite } from "../use-write.js";

/** The parts a pull request screen holds: the pull request, its checks, and its conversation. */
const SHOWN_PARTS: readonly PullRequestPart[] = [
  PULL_REQUEST_PART.PULL_REQUEST,
  PULL_REQUEST_PART.CHECKS,
  PULL_REQUEST_PART.CONVERSATION,
];

/** One pull request, by the workspace whose installation reaches its repository, the repository, and its number. */
export type PullRequestKey = RepositoryPullRequestParams;

/** The parts as the host holds them now, each as a screen draws it: its answer, kept or live, or why it holds none. */
export interface PullRequestParts {
  readonly pullRequest: HeldAnswer<RepositoryOverviewPullRequestAnswerView>;
  readonly checks: HeldAnswer<RepositoryOverviewChecksAnswerView>;
  readonly conversation: HeldAnswer<RepositoryOverviewConversationAnswerView>;
}

/** Says on the console an ask the host refused, which the screen draws without. */
function refused(what: string): (cause: unknown) => void {
  return (error) => console.error(`${what} did not land.`, error);
}

/** One part's read on the document, under the workspace, the repository, and the number. */
export function partIn<Part>(
  slice: AppRepositoryPullRequestHeld<Part>,
  key: PullRequestKey,
): AppHostRead<Part> | undefined {
  return slice[key.workspaceId]?.[key.repository]?.[String(key.number)];
}

/**
 * The pull request's parts as the host holds them, each of those `shown`
 * (every part where none are named) held followed while the screen is in
 * focus and let go as it leaves, as the panel's tab holds
 * them while it shows. Note that the document keeps a part's identity while
 * it does not move, so the screen is drawn again only as one does.
 */
export function usePullRequestParts(
  key: PullRequestKey,
  shown: readonly PullRequestPart[] = SHOWN_PARTS,
): PullRequestParts {
  const acts = useHostActs();
  const follow = useHostFollow();
  const { workspaceId, repository, number } = key;
  useFocusEffect(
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

  const pullRequest = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        partIn(state[LIVE_READ.REPOSITORY_PULL_REQUEST], { workspaceId, repository, number }),
      [workspaceId, repository, number],
    ),
  );

  const checks = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        partIn(state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS], {
          workspaceId,
          repository,
          number,
        }),
      [workspaceId, repository, number],
    ),
  );

  const conversation = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        partIn(state[LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION], {
          workspaceId,
          repository,
          number,
        }),
      [workspaceId, repository, number],
    ),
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

/** What the reviewer and label pickers offer of the pull request's repository, as the host holds it, and the ask that reads it again after a failure. */
export interface ReviewOptions {
  readonly read: HeldAnswer<RepositoryReviewOptionsAnswerView>;
  readonly retry: () => void;
}

/**
 * What the pull request's repository offers its reviewer and label pickers
 * (its labels, the people it may assign, and its teams), held live while
 * the screen is in focus, as the panel holds them once a picker opens. Note
 * that a SwiftUI menu builds its items before it opens, so the page holds
 * them from the start rather than from a picker's first press.
 */
export function useReviewOptions(key: PullRequestKey): ReviewOptions {
  const acts = useHostActs();
  const follow = useHostFollow();
  const { workspaceId, repository, number } = key;
  const part = PULL_REQUEST_PART.REVIEW_OPTIONS;
  useFocusEffect(
    useCallback(
      () =>
        follow(
          () => acts[ACT_KIND.PULL_REQUESTS_PART_FOLLOW]({ part, workspaceId, repository, number }),
          () => undefined,
        ),
      [acts, follow, part, workspaceId, repository, number],
    ),
  );

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        partIn(state[LIVE_READ.REPOSITORY_REVIEW_OPTIONS], { workspaceId, repository, number }),
      [workspaceId, repository, number],
    ),
  );

  const read = useMemo(() => heldAnswer(held), [held]);

  const retry = useCallback(
    () =>
      void acts[ACT_KIND.PULL_REQUESTS_PART_RETRY]({ part, workspaceId, repository, number }).catch(
        refused("The repository's reviewers and labels read"),
      ),
    [acts, part, workspaceId, repository, number],
  );

  return { read, retry };
}

/** Asks every part of the pull request again at once, as Try again and a pull down ask; answers once each ask has landed. */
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
          }).catch(refused("A pull request's read")),
        ),
      ).then(() => undefined),
    [acts, workspaceId, repository, number],
  );
}

/** What a screen says of the last change where GitHub did not make it: our sentence, and GitHub's own words under it where it said some. */
interface WriteNote {
  readonly words: string;
  readonly said?: string | undefined;
}

/** The pull request's changes: the one out, if any, what the last one left to say, and the press that sends one. */
export interface PullRequestWrites {
  readonly pending: PullRequestAction | undefined;
  readonly note: WriteNote | undefined;
  /** Sends the change; answers whether GitHub made it, once the parts it asked again have landed. Nothing is sent while another change is out. */
  readonly write: (request: PullRequestActionRequest) => Promise<boolean>;
}

/**
 * The pull request's changes, one at a time, as the panel's tab makes
 * them: a press while one is out sends nothing; once GitHub answers,
 * whether it made the change or refused it, the parts are asked again and
 * the change stays out until they land; and where GitHub did not make it,
 * its note says why until the next change is sent.
 */
export function usePullRequestWrites(key: PullRequestKey): PullRequestWrites {
  const acts = useHostActs();
  const retry = usePullRequestRetry(key);
  const { workspaceId, repository, number } = key;
  const [pending, setPending] = useState<PullRequestAction | undefined>(undefined);
  const [note, setNote] = useState<WriteNote | undefined>(undefined);
  // Note that the change out is held in a ref as well, because two presses in one frame both read the state from before either.
  const out = useRef(false);
  const write = useWrite();

  const change = useCallback(
    async (request: PullRequestActionRequest) => {
      if (out.current) return false;
      out.current = true;
      setPending(request.action);
      setNote(undefined);

      try {
        // Note that GitHub's own sentence of a refusal is kept beside the words, so the note says both; a change that got no answer says the words alone.
        let said: WriteNote | undefined;

        return await write(
          async () => {
            const answer = await acts[ACT_KIND.PULL_REQUESTS_ACTION]({
              workspaceId,
              repository,
              number,
              request,
            });

            // Note that a refusal may still have moved the pull request, so every answer from GitHub reads again.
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
        out.current = false;
        setPending(undefined);
      }
    },
    [acts, write, retry, workspaceId, repository, number],
  );

  return { pending, note, write: change };
}

/** The pull requests handed, as the same array while they are the same ones, so a follow over them is not opened again as the list is drawn again. */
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

  // Note that new keys are taken as they are drawn, as React keeps a value from the last render, rather than through a ref read while drawing.
  if (same) return held;
  setHeld(keys);

  return keys;
}

/**
 * Each pull request named, held followed while the screen is in focus, as a
 * page drawing their cards offers what each may do, read back by its
 * workspace, repository, and number, so a card of another repository under
 * the same number never reads this one's; one not read yet, or whose read
 * failed, reads as none.
 */
export function usePullRequestsRead(
  keys: readonly PullRequestKey[],
): (key: PullRequestKey) => AgentOverviewPullRequest | undefined {
  const acts = useHostActs();
  const follow = useHostFollow();
  const held = useSameKeys(keys);
  useFocusEffect(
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

  const slice = useQuery({
    ...appStateQuery,
    select: useCallback((state: AppStateSnapshot) => state[LIVE_READ.REPOSITORY_PULL_REQUEST], []),
  }).data;

  return useCallback(
    (key: PullRequestKey) => {
      const rows = slice === undefined ? undefined : partIn(slice, key)?.rows;

      return rows === undefined || "failure" in rows ? undefined : (rows.pullRequest ?? undefined);
    },
    [slice],
  );
}

/** Where an ask of a conversation's older page stands. */
const OLDER_ASK = {
  READING: "reading",
  FAILED: "failed",
  UNLAID: "unlaid",
} as const;

type OlderAskStanding = (typeof OLDER_ASK)[keyof typeof OLDER_ASK];

/** One ask of a conversation's older page: the entry it was read below, and where it stands. */
interface OlderAsk {
  readonly before: string;
  readonly standing: OlderAskStanding;
}

/**
 * The page of `key`'s conversation older than the entries held, read as the
 * reader scrolls to its earlier entries' row and laid below them by the host
 * (`PULL_REQUESTS_CONVERSATION_OLDER`), so no row drawn moves; none where
 * the conversation offers none (`conversationOlderBefore`), as with Instant
 * surfaces off, or where the host laid nothing below the entry it was asked
 * below, as where nothing pageable stands there, so the row links the
 * earlier entries on GitHub. Note that it is asked once below each entry the
 * entries begin at, a failed ask again on Try again alone, and an ask is
 * let go as that entry moves, so a whole newest page that brings the same
 * first entry back asks anew. The screen is drawn for one pull request, so
 * the entry, GitHub's node id, names the ask.
 */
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

      // Note that a page that landed stands asked until the entries it was laid below move, which lets the ask go.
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
          refused("An older page of the pull request's conversation")(cause);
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
