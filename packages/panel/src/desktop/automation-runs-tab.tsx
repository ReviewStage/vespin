import {
  RUNS_SHOWN,
  RUNS_SHOWN_NONE,
  RUNS_SHOWN_WORDS,
  type RunsShown,
  shownRuns,
} from "@repo/features/automation-list-model";
import type { AutomationWorkspaceRun } from "@repo/features/automation-wire";
import {
  type ChoiceItem,
  type CountPart,
  EmptyState,
  List,
  STATUS_TONE,
  type StatusTone,
} from "@repo/ui";
import { ClockIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { CREATOR, RunRow } from "./automation-runs-panel.js";
import type { WorkspaceRunsRead } from "./use-automation-runs.js";

const SHOWN_TONE = {
  [RUNS_SHOWN.ALL]: undefined,
  [RUNS_SHOWN.RUNNING]: STATUS_TONE.WORKING,
  [RUNS_SHOWN.FAILED]: STATUS_TONE.DANGER,
} as const satisfies Record<RunsShown, StatusTone | undefined>;

export function runsCount(count: number, tone: StatusTone): readonly CountPart[] | undefined {
  return count === 0 ? undefined : [{ text: String(count), tone }];
}

export function runsShownChoices(
  runs: readonly AutomationWorkspaceRun[],
): readonly ChoiceItem<RunsShown>[] {
  return Object.values(RUNS_SHOWN).map((shown) => {
    const tone = SHOWN_TONE[shown];

    return {
      value: shown,
      label: RUNS_SHOWN_WORDS[shown],
      count: tone === undefined ? undefined : runsCount(shownRuns(runs, shown).length, tone),
    };
  });
}

export function runningRuns(read: WorkspaceRunsRead): number {
  return read !== undefined && "runs" in read ? shownRuns(read.runs, RUNS_SHOWN.RUNNING).length : 0;
}

export function WorkspaceRuns({
  runs,
  shown,
  mine,
  now,
  onOpenAgent,
  onOpenAutomation,
}: {
  runs: readonly AutomationWorkspaceRun[];
  shown: RunsShown;
  mine: (automationId: string) => boolean;
  now: number;
  onOpenAgent: (agentId: string) => void;
  onOpenAutomation: (automationId: string) => void;
}): React.JSX.Element {
  const kept = shownRuns(runs, shown);

  if (kept.length === 0)
    return <EmptyState icon={<ClockIcon />}>{RUNS_SHOWN_NONE[shown]}</EmptyState>;

  return (
    <div>
      <ReplayMask>
        <List label="Runs">
          {kept.map((run) => (
            <RunRow
              key={run.id}
              run={run}
              keyHolder={mine(run.automation.id) ? undefined : CREATOR}
              automationId={run.automation.id}
              automationName={run.automation.name}
              linked={false}
              now={now}
              onOpenAgent={onOpenAgent}
              onOpenAutomation={() => onOpenAutomation(run.automation.id)}
            />
          ))}
        </List>
      </ReplayMask>
    </div>
  );
}
