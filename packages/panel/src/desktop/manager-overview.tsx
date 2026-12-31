import type { AgentPullRequest, ListedAgent } from "@repo/features/agent-wire";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { inboxLineKind, inboxPreview } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { pullRequestAddressOf } from "@repo/features/link-grammar";
import {
  MANAGER_OVERVIEW_ROWS,
  MANAGER_OVERVIEW_SECTION,
  MANAGER_OVERVIEW_WORDS,
  managerOverview,
  managerOverviewHolds,
  pullRequestOpen,
} from "@repo/features/manager-overview-model";
import type { PersonAgent } from "@repo/features/person-page-model";
import { PERSON_PAGE_WORDS } from "@repo/features/person-page-words";
import type { TaskSummary } from "@repo/features/task-wire";
import { countWords, type Noun, TERM } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  DETAIL_PAGE_INSET,
  DetailPage,
  FailedMark,
  GAP,
  GlyphSlot,
  LIST_INSET,
  List,
  ListRow,
  OneLine,
  PAGE_FRAME,
  PAGE_WIDTH,
  RetryIcon,
  ShowMoreRow,
  STATUS_TONE,
  Stack,
  TrayCard,
  useMinute,
  VisuallyHidden,
} from "@repo/ui";
import { ChartColumnIcon, ICON_SIZE } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { changesTab } from "@repo/ui/tab-strip-model";
import { useQueryClient } from "@tanstack/react-query";
import { type ComponentProps, type ReactNode, useMemo, useState } from "react";
import { actorName, personActor } from "../actor-model.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import { MemberDirectory, useMemberDirectory } from "../member-directory.js";
import { useOpenSettings } from "../open-settings.js";
import { ManagerUsage, ManagerUsageTotals } from "../settings/usage-overview.js";
import { useTaskListCollections, useTaskListRow, useTasksAbout } from "../task-list-collections.js";
import { AgentCard, listedRowSubject } from "../tasks/agent-ref.js";
import { CheckGlyph } from "../tasks/check-glyph.js";
import { inboxLineGlyph } from "../tasks/inbox-item-parts.js";
import { PullRequestMark } from "../tasks/pull-request-mark.js";
import { ReviewBadge } from "../tasks/pull-request-people.js";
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
import { Time } from "../time.js";
import { AGENT_ROW_CELLS, AgentListRow } from "./agent-list-row.js";
import {
  agentProgress,
  PROGRESS_MARK,
  type ProgressMark,
  type ProgressStep,
} from "./agent-progress-model.js";
import { PersonSectionFrame } from "./person-frame.js";
import { RecentTasks } from "./recent-tasks.js";
import { TASK_ROW_CELL, TASK_ROW_EDGES, TaskRowGlyph, TaskRowLine, TaskRows } from "./task-row.js";

const OVERVIEW = "Overview";

const OVERVIEW_WORDS = {
  WAITING: MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.WAITING],
  AGENTS: MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.AGENTS],
  OPEN_TASKS: MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.OPEN_TASKS],
  DONE: MANAGER_OVERVIEW_WORDS[MANAGER_OVERVIEW_SECTION.DONE],
} as const;

const USAGE_WORDS = {
  EVERYONE: "Usage · last 30 days",
  YOURS: "Your usage · last 30 days",
} as const;

const WAITING_ROWS = MANAGER_OVERVIEW_ROWS[MANAGER_OVERVIEW_SECTION.WAITING];

const AGENT_ROWS = MANAGER_OVERVIEW_ROWS[MANAGER_OVERVIEW_SECTION.AGENTS];

const OPEN_TASK_ROWS = MANAGER_OVERVIEW_ROWS[MANAGER_OVERVIEW_SECTION.OPEN_TASKS];

const DONE_ROWS = MANAGER_OVERVIEW_ROWS[MANAGER_OVERVIEW_SECTION.DONE];

function OverviewSection(props: ComponentProps<typeof PersonSectionFrame>): React.JSX.Element {
  return (
    <TrayCard>
      <PersonSectionFrame {...props} />
    </TrayCard>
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
      <ShowMoreRow
        more={rows.length - cap}
        shown={lifted}
        onToggle={() => setLifted((was) => !was)}
      />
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
      titleReplayMasked
      description={inboxPreview(row, nameOf, undefined, links)}
      descriptionReplayMasked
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
      <List label={OVERVIEW_WORDS.WAITING} inset={LIST_INSET.ROW}>
        {shown.map((item) => (
          <WaitingRow key={item.id} item={item} threads={threads} />
        ))}
        {foot}
      </List>
    </OverviewSection>
  );
}

function openPullRequest(
  tasks: Pick<TasksControl, "onShowPanelTab">,
  taskId: string,
  url: string | undefined,
): void {
  const address = url === undefined ? undefined : pullRequestAddressOf(url);

  if (address !== undefined) tasks.onShowPanelTab(taskId, changesTab(address));
}

const STEPS_SHOWN = 3;

const RETRY_NOUN: Noun = { one: "retry", many: "retries" };

function StepMark({ mark }: { mark: ProgressMark | undefined }): ReactNode {
  switch (mark?.kind) {
    case PROGRESS_MARK.CHECKS:
      return <CheckGlyph state={mark.state} />;
    case PROGRESS_MARK.PULL_REQUEST:
      return <PullRequestMark pullRequest={mark} />;
    case PROGRESS_MARK.REVIEW:
      return <ReviewBadge state={mark.state} />;
    case PROGRESS_MARK.FAILED:
      return <FailedMark />;
    case undefined:
      return null;
  }
}

function StepLine({ step, last }: { step: ProgressStep; last: boolean }): React.JSX.Element {
  const { mark, title, at, retries } = step;

  return (
    <TaskRowLine
      cells={AGENT_ROW_CELLS}
      depth={1}
      content={{
        [TASK_ROW_CELL.STATUS]: (
          <TaskRowGlyph>
            <StepMark mark={mark} />
          </TaskRowGlyph>
        ),
        [TASK_ROW_CELL.UPDATED]: last ? <Time at={at} hint={false} /> : null,
      }}
      aside={
        retries === 0 ? null : (
          <>
            <GlyphSlot size={ICON_SIZE.SMALL}>
              <RetryIcon />
            </GlyphSlot>
            <span aria-hidden="true">{retries}</span>
            <VisuallyHidden>{countWords(retries, RETRY_NOUN)}</VisuallyHidden>
          </>
        )
      }
    >
      <OneLine words={title}>
        <ReplayPrivate>{title}</ReplayPrivate>
      </OneLine>
    </TaskRowLine>
  );
}

function StepLines({ steps }: { steps: readonly ProgressStep[] }): React.JSX.Element {
  const [all, setAll] = useState(false);
  const earlier = steps.length - STEPS_SHOWN;
  const shown = all ? steps : steps.slice(-STEPS_SHOWN);

  return (
    <>
      {earlier <= 0 ? null : (
        <TaskRowLine
          cells={AGENT_ROW_CELLS}
          depth={1}
          content={{ [TASK_ROW_CELL.STATUS]: <TaskRowGlyph>{null}</TaskRowGlyph> }}
        >
          <ShowMoreRow more={earlier} shown={all} onToggle={() => setAll((was) => !was)} />
        </TaskRowLine>
      )}
      {shown.map((step, index) => (
        <StepLine key={index} step={step} last={index === shown.length - 1} />
      ))}
    </>
  );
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
  const pullRequest = pullRequests.get(agent.id);
  const [open, setOpen] = useState(false);
  const steps = useMemo(() => agentProgress(agent.milestones), [agent.milestones]);

  const fold =
    steps.length === 0
      ? undefined
      : { open, label: `${subject.name} steps`, onOpenChange: setOpen };

  return (
    <>
      <AgentListRow
        agent={agent}
        agents={agents}
        shown={tasks.shown}
        subject={subject}
        at={at}
        card={<AgentCard subject={subject} models={models} />}
        pullRequest={
          pullRequest !== undefined && pullRequestOpen(pullRequest.state) ? pullRequest : undefined
        }
        runsOn={false}
        fold={fold}
        failureShownBelow={open && steps.at(-1)?.mark?.kind === PROGRESS_MARK.FAILED}
        chosen={undefined}
        more={more}
        onPress={() => tasks.onShowAgent(task.id, agent.id)}
        onOpenPullRequest={() => openPullRequest(tasks, task.id, pullRequest?.url)}
      />
      {open ? <StepLines steps={steps} /> : null}
    </>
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
      <RecentTasks
        tasks={tasks}
        label={title}
        listed={shown}
        unread={unread}
        onOpen={tasks.onSelect}
      />
      {foot}
    </OverviewSection>
  );
}

function ManagerUsageCard({
  workspace,
  manager,
}: {
  workspace: Workspace;
  manager: ListedAgent;
}): React.JSX.Element {
  const openSettings = useOpenSettings();
  const manages = managesWorkspace(workspace);
  const usage = { workspaceId: workspace.id, managerAgentId: manager.id, manages };
  const title = manages ? USAGE_WORDS.EVERYONE : USAGE_WORDS.YOURS;

  return (
    <OverviewSection
      label={title}
      title={title}
      actions={
        <>
          <ManagerUsageTotals {...usage} />
          <Button
            variant={BUTTON_VARIANT.QUIET}
            size={BUTTON_SIZE.COMPACT}
            icon={<ChartColumnIcon />}
            onClick={() =>
              openSettings({
                page: SETTINGS_VIEW.USAGE,
                workspaceId: workspace.id,
                usageManager: { agentId: manager.id, title: manager.title },
              })
            }
          >
            {PERSON_PAGE_WORDS.OPEN_USAGE}
          </Button>
        </>
      }
    >
      <div className="px-(--ui-space-8) pt-(--ui-space-8)">
        <ManagerUsage {...usage} />
      </div>
    </OverviewSection>
  );
}

export function useManagerOverviewHolds(
  tasks: Pick<TasksControl, "agentsCarried" | "typedNames" | "workspace">,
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
        <Stack gap={GAP.BLOCK}>
          {tasks.workspace?.id === manager.workspaceId ? (
            <ManagerUsageCard workspace={tasks.workspace} manager={manager} />
          ) : null}
          {threads === undefined ? null : <WaitingOnYou threads={threads} />}
          <div className="manager-overview-columns">
            <div className="manager-overview-column">
              <ManagerAgents tasks={tasks} agents={overview.agents} pullRequests={byAgent} />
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
      </DetailPage>
    </MemberDirectory>
  );
}
