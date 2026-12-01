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

/**
 * automation-agent-run.tsx -- what a run's task says of the automation run that started its agent: the path to its automation, the run's words after the task's name, and the arrows through the automation's other runs.
 *
 * An agent an automation's run started stands on a task the run made, so
 * that task's bar leads with where it came from, Automations
 * and then its automation, each a press back to that page (the
 * automation's editor), each wearing its glyph, the automation the glyph of
 * what fires it as its row in the Automations list does, so the two are
 * drawn alike, the task's own name last. After the name, in the same row,
 * what fired its run follows: a pull request's chip for a pull request's
 * run, as a Code review's is, kept whole while the name is cut, the
 * firing's glyph and words for any other, which give way first,
 * so the run adds no row of its own under the head; on a phone, whose title
 * row is hidden, what fired it, when, and where its agent stands, whose hint
 * is the run's line as the automation's runs panel reads it, stand on their
 * own bar over the column. At the bar's end two arrows step to the agents of the automation's runs
 * either side, older to the left and newer to the right, with "Run 3 of 5"
 * between them, counted from the oldest. Only runs that started an agent are
 * stepped through, each agent once, at its newest run. The runs are the
 * automation's own, followed live as its runs panel follows them, so a
 * newer run lands while the task stands; an agent whose run is not among
 * them (an automation deleted, or a run older than the runs read) keeps its
 * path and draws no run's words and no arrows.
 */

/** An agent a run started, as the open task's run reads it: which it is, and its automation. */
interface RunStarted {
  readonly id: string;
  readonly createdAt: number;
  readonly automationId?: string | undefined;
  readonly automationName?: string | undefined;
}

/** What the trail's outer place is called, as the automation editor's names it. */
const AUTOMATIONS_PLACE = "Automations";

/** What the arrows are called. */
const OLDER_RUN = "Older run";
const NEWER_RUN = "Newer run";

/** What the place between the arrows counts, as it says it: "Run 3 of 5". */
const RUN_NOUN = "Run";

/** What parts the run's words after the task's name: what fired it, when, and where its agent stands. */
const RUN_SEPARATOR = " · ";

/**
 * An automation's glyph: what fires it (a clock, GitHub's or Sentry's mark),
 * as its row in the Automations list wears it, read off the workspace's
 * automations; the automation's own glyph while they are not read, and for
 * one deleted since.
 */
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

/** The trail an agent an automation started leads its bar with; none for any other agent. */
export function automationTrail(
  agent: Pick<RunStarted, "automationId" | "automationName">,
  workspaceId: string | undefined,
  onOpen: AutomationsDoor["open"],
): readonly ToolbarPlace[] | undefined {
  // Note that a run from before its origin was kept has no name to lead with, so it draws none.
  const name = automationRun(agent)?.name;

  if (name === undefined) return undefined;
  const { automationId } = agent;

  const automations: ToolbarPlace = {
    label: AUTOMATIONS_PLACE,
    icon: <GLYPH.AUTOMATION />,
    onPress: () => onOpen({ kind: AUTOMATIONS_PAGE.LIST }),
  };

  // Note that an automation deleted since keeps its name on the agent, but there is no page to open.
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

/**
 * Opens the agent of an automation's run where it works: on its task, its
 * tab chosen, as any agent on a task opens, so the run's other agents stand
 * beside it as tabs; through its own address where the window does not list
 * it yet, which reads it and opens it on its task or says it is not found.
 */
export function openRunAgent(
  tasks: Pick<TasksControl, "agentsCarried" | "onShowAgent" | "agentView">,
  collections: Pick<TaskListCollections, "agents">,
  agentId: string,
): void {
  const listed = tasks.agentsCarried ? collections.agents.get(agentId) : undefined;
  const taskId = listed?.taskId ?? undefined;

  if (taskId === undefined) tasks.agentView.onOpen(agentId);
  else tasks.onShowAgent(taskId, agentId);
}

/** The agent an automation's run started on its task: the first started of the task's agents a run names, archived ones among them; none on a task no run made. */
export function runAgentOf<Agent extends RunStarted>(agents: readonly Agent[]): Agent | undefined {
  return agents
    .filter((agent) => automationRun(agent)?.name !== undefined)
    .reduce<Agent | undefined>(
      (first, agent) => (first === undefined || agent.createdAt < first.createdAt ? agent : first),
      undefined,
    );
}

/**
 * The open task's run: the agent an automation's run started on it, as
 * `runAgentOf` finds it, and whether any of its agents a run started,
 * archived ones among them, as the automations' directory wants to know;
 * read of those agents' runs alone, so a step of any turn moves no answer.
 * None while the list does not follow the task's agents.
 */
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

/** Where the page's agent's run stands among its automation's runs, followed live; none for an agent no automation started, or while its run is not read. */
export function useAutomationRunPlace(
  agent: Pick<RunStarted, "id" | "automationId"> | undefined,
): AutomationRunPlace | undefined {
  const { read } = useAutomationRuns(agent?.automationId);

  if (agent === undefined || read === undefined || !("runs" in read)) return undefined;

  return automationRunPlace(read.runs, agent.id);
}

/** Where the page's run reads it: what it is, and its agent's own status, read live with the page's agent rather than off the run. */
interface RunShown {
  readonly place: AutomationRunPlace;
  readonly status: AgentSummary["status"];
}

/**
 * The open task's run's words on their own bar over the column, as a phone
 * draws them, whose head has no room for them and whose title row is hidden:
 * what fired the run, when, and where its agent stands
 * (`AutomationRunStrip`), its agent's status followed by its id alone, so its
 * steps draw the bar and nothing more.
 */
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

/** When the run fired, its hint the moment. */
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

/** Where the run's agent stands, its hint the run's line as the automation's runs panel reads it. */
function RunStatus({ place, status }: RunShown): React.JSX.Element {
  return (
    <Tooltip label={automationRunLine(place.run)}>
      <span>
        <ReplayUnmask>{AGENT_STATUS_WORDS[status]}</ReplayUnmask>
      </span>
    </Tooltip>
  );
}

/** The address of the pull request whose event fired the run, as a Code review's run is fired; none for a run no pull request fired. */
export function runPullRequestUrl(place: AutomationRunPlace): string | undefined {
  const { firing } = place.run;
  const url = firing.kind === AUTOMATION_FIRING.GITHUB ? firing.url : undefined;

  return url !== undefined && pullRequestAddressOf(url) !== undefined ? url : undefined;
}

/**
 * The pull request that fired the run after the task's name in its title row
 * (the toolbar's `tag`, which keeps its width while the name is cut): its
 * chip, the one a link to it draws in words (its state's mark and its
 * number, hanging its card), opened as such a link opens. Where its agent
 * stands and when the run fired are left to its tab and to the runs panel.
 */
export function RunPullRequestChip({ url }: { url: string }): React.JSX.Element | null {
  const doors = useMentionDoors();
  const number = pullRequestAddressOf(url)?.number;

  return (number === undefined ? undefined : linkChip(url, `#${number}`, doors)) ?? null;
}

/** What fired a run no pull request fired, after the task's name in its title row (the toolbar's `detail`, which gives way before the name does): the firing's glyph and words, as the automation's runs panel says it. */
export function RunFiringWords({ place }: { place: AutomationRunPlace }): React.JSX.Element {
  const { firing } = place.run;

  return (
    <>
      <FiringGlyph of={firing} /> {automationFiringTitle(firing)}
    </>
  );
}

/** The run's words on their own bar, a tab's (`PaneBar`), as a phone's column draws them over its tabs. */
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

/** The arrows through the automation's runs, older to the left and newer to the right, each stepped back at its end, and where this run stands between them. */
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
