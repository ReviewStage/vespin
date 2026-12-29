import {
  AGENT_CALL_FAILURE,
  type AgentPullRequestViewedAnswerView,
  type AgentPullRequestWriteAnswerView,
} from "@repo/features/agent-view";
import {
  FILE_VIEWED_STATE,
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_OUTCOME,
} from "@repo/features/pull-request-write-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { repositoryPullRequestViewedQuery, useLiveRead } from "../live-reads.js";
import type { ViewedMarks } from "./changes-list.js";
import type { PullRequestSource } from "./pull-request-source.js";
import { noteOf, type WriteNote } from "./pull-request-writes.js";

export interface ViewedFiles {
  readonly marks: ViewedMarks | undefined;
  readonly note: WriteNote | undefined;
  readonly dismiss: () => void;
}

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

function viewedPaths(
  answer: AgentPullRequestViewedAnswerView | undefined,
): ReadonlySet<string> | undefined {
  if (answer === undefined || "failure" in answer) return undefined;

  if (answer.outcome !== PULL_REQUEST_WRITE_OUTCOME.DONE) return undefined;

  return new Set(
    answer.files.flatMap(({ path, state }) => (state === FILE_VIEWED_STATE.VIEWED ? [path] : [])),
  );
}

function took(answer: AgentPullRequestWriteAnswerView): boolean {
  return !("failure" in answer) && answer.outcome === PULL_REQUEST_WRITE_OUTCOME.DONE;
}

export function useViewedFiles(
  source: Pick<PullRequestSource, "pullRequest" | "write">,
  reading: number | undefined,
): ViewedFiles {
  const { pullRequest, write } = source;

  const { held, retry } = useLiveRead(
    repositoryPullRequestViewedQuery(reading === undefined ? undefined : pullRequest),
  );

  const [refused, setRefused] = useState<WriteNote | undefined>(undefined);
  const [dismissed, setDismissed] = useState<AgentPullRequestViewedAnswerView | undefined>();

  const readFor = useRef(reading);
  useEffect(() => {
    const was = readFor.current;
    readFor.current = reading;

    if (was !== undefined && reading !== undefined && was !== reading) {
      void retry();
    }
  }, [reading, retry]);

  const answer: AgentPullRequestViewedAnswerView | undefined =
    heldValue(held) ?? (held.standing === HELD_STANDING.NEVER_FAILED ? UNANSWERED : undefined);

  const paths = useMemo(() => viewedPaths(answer), [answer]);

  const unread = answer === undefined || answer === dismissed ? undefined : noteOf(answer);

  const marks = useMemo((): ViewedMarks | undefined => {
    if (paths === undefined) return undefined;

    return {
      viewed: (path) => paths.has(path),
      toggle: async (path) => {
        setRefused(undefined);

        const answered = await write({
          action: paths.has(path)
            ? PULL_REQUEST_ACTION.UNMARK_FILE_VIEWED
            : PULL_REQUEST_ACTION.MARK_FILE_VIEWED,
          path,
        }).catch((): AgentPullRequestWriteAnswerView => UNANSWERED);

        if (took(answered)) return true;
        setRefused(noteOf(answered));

        return false;
      },
    };
  }, [paths, write]);

  const dismiss = useCallback(() => {
    setRefused(undefined);
    setDismissed(answer);
  }, [answer]);

  return { marks, note: refused ?? unread, dismiss };
}
