import type { AccountFailedRun } from "@repo/features/account-inbox-wire";
import { VIEW_CHOICE_KEY, type ViewChoiceValue } from "@repo/features/view-choice-wire";
import { Schema } from "effect";
import { useEffect, useRef } from "react";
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
  opened: string | undefined,
  staged: boolean,
): boolean {
  const { value: seen, change } = useAccountChoice(
    VIEW_CHOICE_KEY.FAILED_RUNS_SEEN,
    null,
    NONE_SEEN,
    staged,
    useKeptLeaving(KEPT_SEEN),
  );

  const listed = failedRuns.filter(
    (run) => workspaceId === undefined || run.workspaceId === workspaceId,
  );

  const openedRun = listed.find((run) => run.automationId === opened);
  const saw = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (openedRun === undefined) {
      saw.current = undefined;

      return;
    }

    if (seen[openedRun.automationId] === openedRun.id || saw.current === openedRun.id) return;
    saw.current = openedRun.id;

    change((held) =>
      Object.fromEntries(
        failedRuns.flatMap((run) => {
          const runId =
            run.automationId === openedRun.automationId ? run.id : held[run.automationId];

          return runId === undefined ? [] : [[run.automationId, runId]];
        }),
      ),
    );
  }, [openedRun, failedRuns, seen, change]);

  return listed.some((run) => run.automationId !== opened && seen[run.automationId] !== run.id);
}
