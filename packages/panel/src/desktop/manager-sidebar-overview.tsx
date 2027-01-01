import type { ListedAgent } from "@repo/features/agent-wire";
import {
  MANAGER_OVERVIEW_ROWS,
  MANAGER_OVERVIEW_SECTION,
  type ManagerPullRequest,
} from "@repo/features/manager-overview-model";
import type { PersonAgent } from "@repo/features/person-page-model";
import { TASK_STATUS, type TaskSummary } from "@repo/features/task-wire";
import { type Noun, TERM } from "@repo/features/words";
import {
  DETAIL_PAGE_INSET,
  DetailPage,
  GlyphSlot,
  LIST_DENSITY,
  LIST_ROW_INK,
  List,
  ListRow,
  OneLine,
  PAGE_FRAME,
  PAGE_WIDTH,
} from "@repo/ui";
import { ICON_SIZE } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { appPlatform } from "../app-platform.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import { TaskStatusGlyph } from "../entities/entity-glyph.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { pullRequestNumberLabel } from "../tasks/agent-model.js";
import { AgentCard, listedRowSubject } from "../tasks/agent-ref.js";
import { PullRequestMark } from "../tasks/pull-request-mark.js";
import { openTaskInTab } from "../tasks/task-menu-items.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { AGENT_ROW_LOOK, AgentListRow } from "./agent-list-row.js";
import { useCapped, useManagerOverview, useOverviewAgentsControl } from "./manager-overview.js";
import { PersonSectionFrame, RowsSkeleton } from "./person-frame.js";

const SECTION = {
  AGENTS: { label: "Agents", empty: "No agents", noun: TERM.AGENT },
  TASKS: { label: "Tasks", empty: "No tasks", noun: TERM.TASK },
  PULL_REQUESTS: { label: "Pull requests", empty: "No pull requests", noun: TERM.PULL_REQUEST },
} as const satisfies Record<string, { label: string; empty: string; noun: Noun }>;

const ROWS = {
  AGENTS: MANAGER_OVERVIEW_ROWS[MANAGER_OVERVIEW_SECTION.AGENTS],
  TASKS: MANAGER_OVERVIEW_ROWS[MANAGER_OVERVIEW_SECTION.OPEN_TASKS],
  PULL_REQUESTS: MANAGER_OVERVIEW_ROWS[MANAGER_OVERVIEW_SECTION.PULL_REQUESTS],
} as const satisfies Record<keyof typeof SECTION, number>;

function OverviewList<Row>({
  section,
  rows,
  children,
}: {
  section: keyof typeof SECTION;
  rows: readonly Row[];
  children: (row: Row) => ReactNode;
}): React.JSX.Element {
  const { label, empty, noun } = SECTION[section];
  const { shown, foot } = useCapped(rows, ROWS[section]);
  const none = rows.length === 0;

  return (
    <PersonSectionFrame
      label={label}
      title={label}
      count={none ? undefined : rows.length}
      noun={noun}
    >
      <List label={label} density={LIST_DENSITY.DENSE}>
        {none ? <ListRow title={empty} muted /> : shown.map(children)}
      </List>
      <div className="px-ui-4">{foot}</div>
    </PersonSectionFrame>
  );
}

function AgentRow({
  each: { task, agent: handed, at },
  tasks,
  agents,
  more,
}: {
  each: PersonAgent;
  tasks: TasksControl;
  agents: AgentsControl;
  more: boolean;
}): React.JSX.Element {
  const agent: ListedAgent = useTaskListRow(useTaskListCollections().agents, handed.id) ?? handed;
  const { models, pullRequests } = agents;
  const subject = listedRowSubject(agent, at, { models, me: tasks.me, pullRequests });

  return (
    <AgentListRow
      agent={agent}
      agents={agents}
      shown={tasks.shown}
      subject={subject}
      at={at}
      card={<AgentCard subject={subject} models={models} />}
      pullRequest={undefined}
      runsOn={false}
      chosen={undefined}
      more={more}
      look={AGENT_ROW_LOOK.SIDEBAR}
      ink={LIST_ROW_INK.TEXT}
      onPress={() => tasks.onShowAgent(task.id, agent.id)}
      onOpenPullRequest={() => undefined}
    />
  );
}

function TaskLine({ task, tasks }: { task: TaskSummary; tasks: TasksControl }): React.JSX.Element {
  return (
    <ListRow
      leading={<TaskStatusGlyph status={task.status ?? TASK_STATUS.TODO} />}
      title={<OneLine words={task.name}>{task.name}</OneLine>}
      titleReplayMasked
      onPress={() => tasks.onSelect(task.id)}
      onOpenInTab={openTaskInTab(tasks.workspaces, task)}
    />
  );
}

function PullRequestLine({
  each: { pullRequest },
}: {
  each: ManagerPullRequest;
}): React.JSX.Element {
  const openLink = useOpenLink();
  const number = pullRequestNumberLabel(pullRequest);

  return (
    <ListRow
      leading={
        <GlyphSlot size={ICON_SIZE.MEDIUM}>
          <PullRequestMark pullRequest={pullRequest} />
        </GlyphSlot>
      }
      title={
        <OneLine words={`${number} ${pullRequest.title}`}>
          <span className="text-muted-foreground tabular-nums">{number}</span>{" "}
          <ReplayPrivate>{pullRequest.title}</ReplayPrivate>
        </OneLine>
      }
      linkHref={pullRequest.url}
      onPress={() => openLink(pullRequest.url)}
      onOpenInTab={() => appPlatform().openGitHub(pullRequest.url)}
    />
  );
}

export function ManagerSidebarOverview({
  tasks,
  managerId,
}: {
  tasks: TasksControl;
  managerId: string;
}): React.JSX.Element {
  const { overview, read } = useManagerOverview(tasks, managerId);
  const agents = useOverviewAgentsControl(tasks);
  const more = !useCoarsePointer();

  return (
    <DetailPage
      frame={PAGE_FRAME.TOOLBAR}
      subject={managerId}
      label="Overview"
      width={PAGE_WIDTH.FULL}
      inset={DETAIL_PAGE_INSET.READING}
    >
      {read ? (
        <>
          <OverviewList section="AGENTS" rows={overview.agents}>
            {(each) => (
              <AgentRow key={each.agent.id} each={each} tasks={tasks} agents={agents} more={more} />
            )}
          </OverviewList>
          <OverviewList section="TASKS" rows={[...overview.openTasks, ...overview.doneThisWeek]}>
            {(task) => <TaskLine key={task.id} task={task} tasks={tasks} />}
          </OverviewList>
          <OverviewList section="PULL_REQUESTS" rows={overview.pullRequests}>
            {(each) => <PullRequestLine key={each.agent.id} each={each} />}
          </OverviewList>
        </>
      ) : (
        <RowsSkeleton label="Overview" />
      )}
    </DetailPage>
  );
}
