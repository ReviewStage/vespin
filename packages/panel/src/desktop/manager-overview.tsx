import type { AgentPullRequest, ListedAgent } from "@repo/features/agent-wire";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { inboxLineKind, inboxPreview } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { pullRequestAddressOf } from "@repo/features/link-grammar";
import {
  MANAGER_OVERVIEW_ROWS,
  MANAGER_OVERVIEW_SECTION,
  MANAGER_OVERVIEW_WORDS,
  type ManagerPullRequest,
  managerOverview,
  managerOverviewHolds,
} from "@repo/features/manager-overview-model";
import type { PersonAgent } from "@repo/features/person-page-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { TERM } from "@repo/features/words";
import {
  CARD_LOOK,
  CARD_PADDING,
  Card,
  CountParts,
  DETAIL_PAGE_INSET,
  DetailPage,
  GAP,
  LIST_INSET,
  List,
  ListRow,
  linesCount,
  PAGE_FRAME,
  PAGE_WIDTH,
  ShowMoreRow,
  STATUS_TONE,
  Stack,
  TASK_ROW_CELL,
  TASK_ROW_EDGES,
  TaskRow,
  type TaskRowCell,
  TaskRowGlyph,
  TaskRows,
  TEXT_ELEMENT,
  TEXT_FONT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  useMinute,
} from "@repo/ui";
import { actorName, personActor } from "@repo/ui/actor-model";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { changesTab } from "@repo/ui/tab-strip-model";
import { useQueryClient } from "@tanstack/react-query";
import { type ComponentProps, useMemo, useState } from "react";
import { useCoarsePointer } from "../coarse-pointer.js";
import { MemberDirectory, useMemberDirectory } from "../member-directory.js";
import { useTaskListCollections, useTaskListRow, useTasksAbout } from "../task-list-collections.js";
import { AgentCard, listedRowSubject } from "../tasks/agent-ref.js";
import { inboxLineGlyph } from "../tasks/inbox-item-parts.js";
import { PullRequestMark } from "../tasks/pull-request-mark.js";
import type { AgentThreads } from "../tasks/threads-dock.js";
import { type AgentsControl, placeAgents, readAgentById } from "../tasks/use-agents.js";
import { usePlainLinkNames } from "../tasks/use-link-standing.js";
import { useUnreadTasks } from "../tasks/use-task-looks.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import {
  agentTaskIds,
  useAgentsOf,
  useListedAgentPullRequests,
} from "../tasks/use-workspace-agents.js";
import { AGENT_ROW_CELLS, AgentListRow } from "./agent-list-row.js";
import { usePullRequestTabAsked } from "./pages-on-demand.js";
import { PersonSectionFrame } from "./person-frame.js";
import { RecentTasks } from "./recent-tasks.js";

const OVERVIEW = "Overview";

const OVERVIEW_WORDS = {
  WAITING: MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.WAITING],
  AGENTS: MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.AGENTS],
  PULL_REQUESTS: MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.PULL_REQUESTS],
  OPEN_TASKS: MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.OPEN_TASKS],
  DONE: MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.DONE],
} as const;

const WAITING_ROWS = MANAGER_OVERVIEW_ROWS[MANAGER_OVERVIEW_SECTION.WAITING];

const AGENT_ROWS = MANAGER_OVERVIEW_ROWS[MANAGER_OVERVIEW_SECTION.AGENTS];

const PULL_REQUEST_ROWS = MANAGER_OVERVIEW_ROWS[MANAGER_OVERVIEW_SECTION.PULL_REQUESTS];

const OPEN_TASK_ROWS = MANAGER_OVERVIEW_ROWS[MANAGER_OVERVIEW_SECTION.OPEN_TASKS];

const DONE_ROWS = MANAGER_OVERVIEW_ROWS[MANAGER_OVERVIEW_SECTION.DONE];

const PULL_REQUEST_ROW_CELLS = [
  TASK_ROW_CELL.KEY,
  TASK_ROW_CELL.STATUS,
  TASK_ROW_CELL.SUB_TASKS,
] as const satisfies readonly TaskRowCell[];

function OverviewSection(props: ComponentProps<typeof PersonSectionFrame>): React.JSX.Element {
  return (
    <Card look={CARD_LOOK.SURFACE} padding={CARD_PADDING.SNUG}>
      <PersonSectionFrame {...props} />
    </Card>
  );
}

interface Capped<Row> {
  readonly shown: readonly Row[];
  readonly foot: React.JSX.Element | null;
}

function useCapped<Row>(rows: readonly Row[], cap: number): Capped<Row> {
  const [lifted, setLifted] = useState(false);

  return {
    shown: lifted ? rows : rows.slice(0, cap),
    foot: (
      <ReplayUnmask>
        <ShowMoreRow
          more={rows.length - cap}
          shown={lifted}
          onToggle={() => setLifted((was) => !was)}
        />
      </ReplayUnmask>
    ),
  };
}

function WaitingRow({
  item,
  threads,
}: {
  item: InboxItem;
  threads: AgentThreads;
}): React.JSX.Element {
  const directory = useMemberDirectory();

  const nameOf = (member: Parameters<typeof personActor>[0]) =>
    actorName(personActor(member, directory.members, directory.readerId, directory.former));

  const row = inboxRowOf(item);
  const links = usePlainLinkNames();

  return (
    <ListRow
      leading={inboxLineGlyph(inboxLineKind(row))}
      title={item.title}
      description={inboxPreview(row, nameOf, undefined, links)}
      chevron
      onPress={() => threads.onOpen(item)}
    />
  );
}

function WaitingOnYou({ threads }: { threads: AgentThreads }): React.JSX.Element | null {
  const { shown, foot } = useCapped(threads.waiting, WAITING_ROWS);

  if (threads.waiting.length === 0) return null;

  return (
    <OverviewSection
      label={OVERVIEW_WORDS.WAITING}
      title={OVERVIEW_WORDS.WAITING}
      count={threads.waiting.length}
      noun={TERM.INBOX_ITEM}
      tone={STATUS_TONE.ATTENTION}
    >
      <ReplayMask>
        <List label={OVERVIEW_WORDS.WAITING} inset={LIST_INSET.ROW}>
          {shown.map((item) => (
            <WaitingRow key={item.id} item={item} threads={threads} />
          ))}
          {foot}
        </List>
      </ReplayMask>
    </OverviewSection>
  );
}

function openPullRequest(tasks: TasksControl, taskId: string, url: string | undefined): void {
  const address = url === undefined ? undefined : pullRequestAddressOf(url);

  if (address !== undefined) tasks.onShowPanelTab(taskId, changesTab(address));
}

function ManagerAgentRow({
  each,
  tasks,
  agents,
  pullRequests,
  more,
}: {
  each: PersonAgent;
  tasks: TasksControl;
  agents: AgentsControl;
  pullRequests: ReadonlyMap<string, AgentPullRequest>;
  more: boolean;
}): React.JSX.Element {
  const { task, agent: handed, at } = each;
  const agent = useTaskListRow(useTaskListCollections().agents, handed.id) ?? handed;
  const { models } = agents;
  const subject = listedRowSubject(agent, at, { models, me: tasks.me, pullRequests });

  return (
    <AgentListRow
      agent={agent}
      agents={agents}
      shown={tasks.shown}
      subject={subject}
      at={at}
      card={<AgentCard subject={subject} models={models} />}
      pullRequest={pullRequests.get(agent.id)}
      chosen={undefined}
      more={more}
      onPress={() => tasks.onShowAgent(task.id, agent.id)}
      onOpenPullRequest={() => openPullRequest(tasks, task.id, pullRequests.get(agent.id)?.url)}
    />
  );
}

function ManagerAgents({
  tasks,
  agents,
  pullRequests,
}: {
  tasks: TasksControl;
  agents: readonly PersonAgent[];
  pullRequests: ReadonlyMap<string, AgentPullRequest>;
}): React.JSX.Element | null {
  const { shown, foot } = useCapped(agents, AGENT_ROWS);
  const more = !useCoarsePointer();
  const queryClient = useQueryClient();

  const control: AgentsControl = {
    ...placeAgents(tasks.agents),
    readAgent: (agentId: string) => readAgentById(queryClient, agentId),
  };

  if (agents.length === 0) return null;

  return (
    <OverviewSection
      label={OVERVIEW_WORDS.AGENTS}
      title={OVERVIEW_WORDS.AGENTS}
      count={agents.length}
      noun={TERM.AGENT}
    >
      <ReplayMask>
        <TaskRows
          label={OVERVIEW_WORDS.AGENTS}
          cells={AGENT_ROW_CELLS}
          more={more}
          edges={TASK_ROW_EDGES.UNCHOSEN}
        >
          {shown.map((each) => (
            <ManagerAgentRow
              key={each.agent.id}
              each={each}
              tasks={tasks}
              agents={control}
              pullRequests={pullRequests}
              more={more}
            />
          ))}
        </TaskRows>
        {foot}
      </ReplayMask>
    </OverviewSection>
  );
}

function PullRequestKey({ number }: { number: number }): React.JSX.Element {
  return (
    <Text
      as={TEXT_ELEMENT.SPAN}
      variant={TEXT_VARIANT.CAPTION}
      tone={TEXT_TONE.MUTED}
      font={TEXT_FONT.MONO}
      aria-hidden
    >
      {`#${number}`}
    </Text>
  );
}

function ManagerPullRequests({
  tasks,
  pullRequests,
}: {
  tasks: TasksControl;
  pullRequests: readonly ManagerPullRequest[];
}): React.JSX.Element | null {
  const { shown, foot } = useCapped(pullRequests, PULL_REQUEST_ROWS);
  usePullRequestTabAsked(pullRequests.length > 0);

  if (pullRequests.length === 0) return null;

  return (
    <OverviewSection
      label={OVERVIEW_WORDS.PULL_REQUESTS}
      title={OVERVIEW_WORDS.PULL_REQUESTS}
      count={pullRequests.length}
      noun={TERM.PULL_REQUEST}
    >
      <ReplayMask>
        <TaskRows
          label={OVERVIEW_WORDS.PULL_REQUESTS}
          cells={PULL_REQUEST_ROW_CELLS}
          more={false}
          edges={TASK_ROW_EDGES.UNCHOSEN}
        >
          {shown.map(({ pullRequest, task }) => (
            <TaskRow
              key={pullRequest.url}
              taskId={pullRequest.url}
              name={pullRequest.title}
              cells={PULL_REQUEST_ROW_CELLS}
              content={{
                [TASK_ROW_CELL.KEY]: (
                  <ReplayUnmask>
                    <PullRequestKey number={pullRequest.number} />
                  </ReplayUnmask>
                ),
                [TASK_ROW_CELL.STATUS]: (
                  <ReplayUnmask>
                    <TaskRowGlyph>
                      <PullRequestMark pullRequest={pullRequest} />
                    </TaskRowGlyph>
                  </ReplayUnmask>
                ),
                [TASK_ROW_CELL.SUB_TASKS]: (
                  <ReplayUnmask>
                    <CountParts parts={linesCount(pullRequest.additions, pullRequest.deletions)} />
                  </ReplayUnmask>
                ),
              }}
              more={false}
              onOpen={() => openPullRequest(tasks, task.id, pullRequest.url)}
            />
          ))}
        </TaskRows>
        {foot}
      </ReplayMask>
    </OverviewSection>
  );
}

function ManagerTasks({
  tasks,
  title,
  listed,
  cap,
  unread,
}: {
  tasks: TasksControl;
  title: string;
  listed: readonly TaskSummary[];
  cap: number;
  unread: (task: TaskSummary) => boolean;
}): React.JSX.Element | null {
  const { shown, foot } = useCapped(listed, cap);

  if (listed.length === 0) return null;

  return (
    <OverviewSection label={title} title={title} count={listed.length} noun={TERM.TASK}>
      <ReplayMask>
        <RecentTasks
          tasks={tasks}
          label={title}
          listed={shown}
          unread={unread}
          onOpen={tasks.onSelect}
        />
        {foot}
      </ReplayMask>
    </OverviewSection>
  );
}

export function useManagerOverviewHolds(
  tasks: TasksControl,
  managerId: string,
  waiting: number,
): boolean {
  const now = useMinute();
  const liveAgents = useAgentsOf(tasks.agentsCarried, { startedByAgent: managerId });
  const workedOn = useMemo(() => agentTaskIds(liveAgents), [liveAgents]);

  const listed = useTasksAbout(tasks.typedNames, tasks.workspace?.id, {
    agentId: managerId,
    taskIds: workedOn,
  });

  const overview = useMemo(
    () =>
      managerOverview({
        managerId,
        tasks: listed,
        agents: liveAgents,
        pullRequests: undefined,
        now,
      }),
    [managerId, listed, liveAgents, now],
  );

  return managerOverviewHolds(overview, waiting);
}

export function ManagerOverview({
  tasks,
  manager,
  threads,
  staged,
}: {
  tasks: TasksControl;
  manager: ListedAgent;
  threads: AgentThreads | undefined;
  staged: boolean;
}): React.JSX.Element {
  const now = useMinute();
  const unread = useUnreadTasks({ staged });
  const liveAgents = useAgentsOf(tasks.agentsCarried, { startedByAgent: manager.id });
  const workedOn = useMemo(() => agentTaskIds(liveAgents), [liveAgents]);

  const listed = useTasksAbout(tasks.typedNames, tasks.workspace?.id, {
    agentId: manager.id,
    taskIds: workedOn,
  });

  const listedPullRequests = useListedAgentPullRequests(tasks.agentsCarried);

  const overview = useMemo(
    () =>
      managerOverview({
        managerId: manager.id,
        tasks: listed,
        agents: liveAgents,
        pullRequests: listedPullRequests,
        now,
      }),
    [manager.id, listed, liveAgents, listedPullRequests, now],
  );

  const byAgent = useMemo(
    () => new Map(overview.pullRequests.map((each) => [each.agent.id, each.pullRequest])),
    [overview.pullRequests],
  );

  return (
    <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
      <DetailPage
        frame={PAGE_FRAME.TOOLBAR}
        subject={manager.id}
        label={OVERVIEW}
        width={PAGE_WIDTH.FULL}
        inset={DETAIL_PAGE_INSET.TOOLBAR}
      >
        <ReplayUnmask>
          <Stack gap={GAP.BLOCK}>
            {threads === undefined ? null : <WaitingOnYou threads={threads} />}
            <div className="manager-overview-columns">
              <div className="manager-overview-column">
                <ManagerAgents tasks={tasks} agents={overview.agents} pullRequests={byAgent} />
                <ManagerPullRequests tasks={tasks} pullRequests={overview.pullRequests} />
              </div>
              <div className="manager-overview-column">
                <ManagerTasks
                  tasks={tasks}
                  title={OVERVIEW_WORDS.OPEN_TASKS}
                  listed={overview.openTasks}
                  cap={OPEN_TASK_ROWS}
                  unread={unread}
                />
                <ManagerTasks
                  tasks={tasks}
                  title={OVERVIEW_WORDS.DONE}
                  listed={overview.doneThisWeek}
                  cap={DONE_ROWS}
                  unread={unread}
                />
              </div>
            </div>
          </Stack>
        </ReplayUnmask>
      </DetailPage>
    </MemberDirectory>
  );
}
