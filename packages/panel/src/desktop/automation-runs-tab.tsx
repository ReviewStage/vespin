import {
  RUNS_SHOWN,
  RUNS_SHOWN_NONE,
  RUNS_SHOWN_WORDS,
  type RunsShown,
  shownRuns,
} from "@repo/features/automation-list-model";
import type { AutomationWorkspaceRun } from "@repo/features/automation-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  type ChoiceItem,
  type CountPart,
  EmptyState,
  ErrorState,
  List,
  STATUS_TONE,
  type StatusTone,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { unreadShown } from "../failure-report.js";
import { CREATOR, OlderRunsFoot, RunRow } from "./automation-runs-panel.js";
import type { OlderWorkspaceRuns, WorkspaceRunsRead } from "./use-automation-runs.js";

const OLDER_RUNS_UNREAD_LINE = "Couldn't load the earlier runs.";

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

function OlderRuns({
  older,
  oldest,
}: {
  older: OlderWorkspaceRuns;
  oldest: string | undefined;
}): React.JSX.Element | null {
  if (older.failed) {
    return (
      <ErrorState
        failure={unreadShown(FAILURE_SURFACE.AUTOMATION_RUNS_READ)}
        onRetry={older.retry}
        title={OLDER_RUNS_UNREAD_LINE}
      />
    );
  }

  return older.load === undefined ? null : <OlderRunsFoot key={oldest} onNear={older.load} />;
}

export function WorkspaceRuns({
  runs,
  older,
  shown,
  mine,
  now,
  onOpenAgent,
  onOpenAutomation,
}: {
  runs: readonly AutomationWorkspaceRun[];
  older?: OlderWorkspaceRuns | undefined;
  shown: RunsShown;
  mine: (automationId: string) => boolean;
  now: number;
  onOpenAgent: (agentId: string) => void;
  onOpenAutomation: (automationId: string) => void;
}): React.JSX.Element {
  const kept = shownRuns(runs, shown);

  const foot =
    older === undefined || shown !== RUNS_SHOWN.ALL ? null : (
      <OlderRuns older={older} oldest={runs.at(-1)?.id} />
    );

  if (kept.length === 0)
    return (
      <EmptyState icon={<EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />}>
        {RUNS_SHOWN_NONE[shown]}
      </EmptyState>
    );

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
      {foot}
    </div>
  );
}
