import type { AccountFailedRun } from "@repo/features/account-inbox-wire";
import { VIEW_CHOICE_KEY, type ViewChoiceValue } from "@repo/features/view-choice-wire";
import { Schema } from "effect";
import { useEffect } from "react";
import { keptKey, useKeptLeaving } from "../use-kept.js";
import { useAccountChoice } from "../view-choices.js";

const KEPT_SEEN = keptKey(
  "app.seenFailedRuns",
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)),
);

type Seen = ViewChoiceValue<typeof VIEW_CHOICE_KEY.FAILED_RUNS_SEEN>;

const NONE_SEEN: Seen = {};

export function useFailedRunsMark(
  failedRuns: readonly AccountFailedRun[],
  workspaceId: string | undefined,
  looking: boolean,
  staged: boolean,
): boolean {
  const { value: seen, change } = useAccountChoice(
    VIEW_CHOICE_KEY.FAILED_RUNS_SEEN,
    null,
    NONE_SEEN,
    staged,
    useKeptLeaving(KEPT_SEEN),
  );

  const unseen = failedRuns.some(
    (run) =>
      (workspaceId === undefined || run.workspaceId === workspaceId) &&
      seen[run.automationId] !== run.id,
  );

  useEffect(() => {
    if (!looking || !unseen) return;

    change((held) =>
      Object.fromEntries(
        failedRuns.flatMap((run) => {
          const runId =
            workspaceId === undefined || run.workspaceId === workspaceId
              ? run.id
              : held[run.automationId];

          return runId === undefined ? [] : [[run.automationId, runId]];
        }),
      ),
    );
  }, [looking, unseen, failedRuns, workspaceId, change]);

  return unseen && !looking;
}
