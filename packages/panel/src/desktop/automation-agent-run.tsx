import type { AgentSummary } from "@repo/features/agent-wire";
import {
  AGENT_STATUS_WORDS,
  type AutomationRunPlace,
  automationFiringTitle,
  automationRunLine,
  automationRunPlace,
} from "@repo/features/automation-list-model";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import { pullRequestAddressOf } from "@repo/features/link-grammar";
import { automationRun } from "@repo/features/model-label";
import { momentText, sinceText } from "@repo/features/time-format";
import type { TaskListCollections } from "@repo/host/task-list-following";
import {
  FiringGlyph,
  PAGER_AXIS,
  PAGER_COUNT,
  Pager,
  PaneBar,
  QuietWords,
  type ToolbarPlace,
  Tooltip,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { and, eq, isUndefined, not, or, useLiveQuery } from "@tanstack/react-db";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { automationsQuery } from "../live-reads.js";
import type { AutomationsDoor } from "../places/routed-doors.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { AUTOMATIONS_PAGE } from "../tasks/automations-place.js";
import { linkChip } from "../tasks/mention-chip.js";
import { useMentionDoors } from "../tasks/task-mentions.js";
import { type TaskAgentsControl, useTaskAgent } from "../tasks/use-agents.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useAutomationRuns } from "./use-automation-runs.js";

interface RunStarted {
  readonly id: string;
  readonly createdAt: number;
  readonly automationId?: string | undefined;
  readonly automationName?: string | undefined;
}

const AUTOMATIONS_PLACE = "Automations";

const OLDER_RUN = "Older run";
const NEWER_RUN = "Newer run";

const RUN_NOUN = "Run";

const RUN_SEPARATOR = " · ";

export function AutomationGlyph({
  workspaceId,
  automationId,
}: {
  workspaceId: string | undefined;
  automationId: string | undefined;
}): React.JSX.Element {
  const { data } = useQuery(automationsQuery(workspaceId));
  const trigger = data?.find((automation) => automation.id === automationId)?.trigger;

  return trigger === undefined ? <GLYPH.AUTOMATION /> : <FiringGlyph of={trigger} />;
}

export function automationTrail(
  agent: Pick<RunStarted, "automationId" | "automationName">,
  workspaceId: string | undefined,
  onOpen: AutomationsDoor["open"],
): readonly ToolbarPlace[] | undefined {
  const name = automationRun(agent)?.name;

  if (name === undefined) return undefined;
  const { automationId } = agent;

  const automations: ToolbarPlace = {
    label: AUTOMATIONS_PLACE,
    icon: <GLYPH.AUTOMATION />,
    onPress: () => onOpen({ kind: AUTOMATIONS_PAGE.LIST }),
  };

  if (automationId === undefined) return [automations];

  return [
    automations,
    {
      label: name,
      icon: <AutomationGlyph workspaceId={workspaceId} automationId={automationId} />,
      onPress: () => onOpen({ kind: AUTOMATIONS_PAGE.EDIT, automationId }),
    },
  ];
}

export function openRunAgent(
  tasks: Pick<TasksControl, "agentsCarried" | "onShowAgent" | "agentView">,
  collections: Pick<TaskListCollections, "agents" | "paging">,
  agentId: string,
): void {
  const open = (): void => {
    const listed = tasks.agentsCarried ? collections.agents.get(agentId) : undefined;
    const taskId = listed?.taskId ?? undefined;

    if (taskId === undefined) tasks.agentView.onOpen(agentId);
    else tasks.onShowAgent(taskId, agentId);
  };

  if (!tasks.agentsCarried || collections.agents.get(agentId) !== undefined) open();
  else collections.paging.landed({ agentIds: [agentId], agentsOfTasks: [] }, open);
}

export function runAgentOf<Agent extends RunStarted>(agents: readonly Agent[]): Agent | undefined {
  return agents
    .filter((agent) => automationRun(agent)?.name !== undefined)
    .reduce<Agent | undefined>(
      (first, agent) => (first === undefined || agent.createdAt < first.createdAt ? agent : first),
      undefined,
    );
}

export function useTaskRun(control: TaskAgentsControl): {
  readonly agent: RunStarted | undefined;
  readonly any: boolean;
} {
  const collections = useTaskListCollections();
  const { taskId, followed } = control.rows;

  const { data: started } = useLiveQuery((q) =>
    taskId === undefined || !followed
      ? undefined
      : q
          .from({ agent: collections.agents })
          .where(({ agent }) =>
            and(
              eq(agent.taskId, taskId),
              or(not(isUndefined(agent.automationId)), not(isUndefined(agent.automationName))),
            ),
          )
          .select(({ agent }) => ({
            id: agent.id,
            createdAt: agent.createdAt,
            automationId: agent.automationId,
            automationName: agent.automationName,
          })),
  );

  return useMemo(() => {
    const runs = started ?? [];

    return {
      agent: runAgentOf(runs),
      any: runs.some((agent) => agent.automationId !== undefined),
    };
  }, [started]);
}

export function useAutomationRunPlace(
  agent: Pick<RunStarted, "id" | "automationId"> | undefined,
): AutomationRunPlace | undefined {
  const { read } = useAutomationRuns(agent?.automationId);

  if (agent === undefined || read === undefined || !("runs" in read)) return undefined;

  return automationRunPlace(read.runs, agent.id);
}

interface RunShown {
  readonly place: AutomationRunPlace;
  readonly status: AgentSummary["status"];
}

export function TaskRunStrip({
  agents,
  agentId,
  place,
}: {
  agents: TaskAgentsControl;
  agentId: string;
  place: AutomationRunPlace;
}): React.JSX.Element | null {
  const status = useTaskAgent(agents, agentId)?.status;

  return status === undefined ? null : <AutomationRunStrip place={place} status={status} />;
}

function RunSince({ place }: Pick<RunShown, "place">): React.JSX.Element {
  const now = useMinute();
  const { firedAt } = place.run;

  return (
    <Tooltip label={momentText(firedAt)}>
      <span>
        <ReplayUnmask>{sinceText(firedAt, now)}</ReplayUnmask>
      </span>
    </Tooltip>
  );
}

function RunStatus({ place, status }: RunShown): React.JSX.Element {
  return (
    <Tooltip label={automationRunLine(place.run)}>
      <span>
        <ReplayUnmask>{AGENT_STATUS_WORDS[status]}</ReplayUnmask>
      </span>
    </Tooltip>
  );
}

export function runPullRequestUrl(place: AutomationRunPlace): string | undefined {
  const { firing } = place.run;
  const url = firing.kind === AUTOMATION_FIRING.GITHUB ? firing.url : undefined;

  return url !== undefined && pullRequestAddressOf(url) !== undefined ? url : undefined;
}

export function RunPullRequestChip({ url }: { url: string }): React.JSX.Element | null {
  const doors = useMentionDoors();
  const number = pullRequestAddressOf(url)?.number;

  return (number === undefined ? undefined : linkChip(url, `#${number}`, doors)) ?? null;
}

export function RunFiringWords({ place }: { place: AutomationRunPlace }): React.JSX.Element {
  const { firing } = place.run;

  return (
    <>
      <FiringGlyph of={firing} /> {automationFiringTitle(firing)}
    </>
  );
}

function AutomationRunStrip({ place, status }: RunShown): React.JSX.Element {
  const { firing } = place.run;

  return (
    <PaneBar
      mark={<FiringGlyph of={firing} />}
      title={automationFiringTitle(firing)}
      detail={
        <QuietWords>
          <RunSince place={place} />
          {RUN_SEPARATOR}
          <RunStatus place={place} status={status} />
        </QuietWords>
      }
    />
  );
}

export function AutomationRunSteps({
  place,
  onOpenAgent,
}: {
  place: AutomationRunPlace;
  onOpenAgent: (agentId: string) => void;
}): React.JSX.Element {
  const { older, newer } = place;

  return (
    <Pager
      axis={PAGER_AXIS.HORIZONTAL}
      count={PAGER_COUNT.BETWEEN}
      place={{ at: place.at, total: place.count, noun: RUN_NOUN }}
      previous={{
        label: OLDER_RUN,
        onStep: older === undefined ? undefined : () => onOpenAgent(older),
      }}
      next={{
        label: NEWER_RUN,
        onStep: newer === undefined ? undefined : () => onOpenAgent(newer),
      }}
    />
  );
}
