import { DEVICE_STANDING } from "@repo/features/agent-wire";
import { DEVICE_PLATFORM_NAME } from "@repo/features/device-platform";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { pullRequestAddressOf } from "@repo/features/link-grammar";
import type { MachineUsage } from "@repo/features/machine-command-wire";
import { isThisMac, THIS_MAC, type ThisMac } from "@repo/features/machine-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { agentLastMovedAt } from "@repo/features/task-agents-model";
import { countWords, loadingWords, REFRESH_FAILED_WORDS, TERM } from "@repo/features/words";
import type { WorkspaceMachine } from "@repo/features/workspace-wire";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import {
  COLLECTION_STATE,
  CollectionPage,
  type CollectionState,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  MachineCard,
  MachineCardGrid,
  MachineCardGridSkeleton,
  PAGE_FRAME,
  PROGRESS_TONE,
  TaskRowSkeleton,
  TaskRows,
  Toolbar,
  type UsageMeterRow,
} from "@repo/ui";
import { personActor } from "@repo/ui/actor-model";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { changesTab } from "@repo/ui/tab-strip-model";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { unreadShown } from "../failure-report.js";
import { MACHINES_WORDS } from "../history-titles.js";
import { useThisMac } from "../machine-name.js";
import { useWorkspaceDirectory } from "../member-directory.js";
import { useOpenSettings } from "../open-settings.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import {
  useAgentsPending,
  useTaskListCollections,
  useTaskListRow,
} from "../task-list-collections.js";
import { AgentCard, listedRowSubject } from "../tasks/agent-ref.js";
import { DeviceStandingGlyph } from "../tasks/runs-on.js";
import { useListedPullRequest } from "../tasks/use-agent-pull-request.js";
import { type AgentsControl, placeAgents, readAgentById } from "../tasks/use-agents.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useWorkspaceMachines } from "../tasks/workspace-machines.js";
import { AGENT_ROW_CELLS, AgentListRow } from "./agent-list-row.js";
import { PersonSectionFrame } from "./person-frame.js";
import { PhoneHead } from "./phone-head.js";

const MACHINES_PAGE_WORDS = {
  YOURS: "Your machines",
  TEAMMATE: "A teammate",
  RUNNING: "Running",
  NONE_RUNNING: "None",
  RUNNING_LIST: "Running agents",
  UNREAD: "The workspace's machines couldn't be read.",
  EMPTY: "No machines are connected to this workspace yet.",
  ADD: "Add a machine",
  CPU: "CPU",
  MEMORY: "Memory",
} as const;

const BUSY_PERCENT = 90;

const SKELETON_CARDS = 3;

const NOTHING = (): void => undefined;

const AGENT_ROW_SKELETON_WIDTH = "60%";

type RunningAgent = NonNullable<WorkspaceMachine["running"]>[number];

const NO_RUNNING: readonly RunningAgent[] = [];

interface MachineGroup {
  readonly userId: string;
  readonly name: string;
  readonly title: string;
  readonly machines: readonly WorkspaceMachine[];
}

function pageState(read: ReturnType<typeof useWorkspaceMachines>): CollectionState {
  if (read.reading) return COLLECTION_STATE.LOADING;

  if (read.failed && read.machines.length === 0) return COLLECTION_STATE.ERROR;

  return read.machines.length === 0 ? COLLECTION_STATE.EMPTY : COLLECTION_STATE.READY;
}

function machineGroups(
  machines: readonly WorkspaceMachine[],
  readerId: string | undefined,
  nameOf: (userId: string) => string,
): readonly MachineGroup[] {
  const owners = [...new Set(machines.map((machine) => machine.userId))];

  const groups = owners.map((userId) => ({
    userId,
    name: nameOf(userId),
    title: userId === readerId ? MACHINES_PAGE_WORDS.YOURS : nameOf(userId),
    machines: machines.filter((machine) => machine.userId === userId),
  }));

  return groups.toSorted((one, other) => {
    if (one.userId === readerId) return -1;

    if (other.userId === readerId) return 1;

    return one.title.localeCompare(other.title);
  });
}

function usageRow(label: string, usedPercent: number): UsageMeterRow {
  return {
    label,
    usedPercent,
    tone: usedPercent >= BUSY_PERCENT ? PROGRESS_TONE.ATTENTION : PROGRESS_TONE.WORKING,
  };
}

function usageRows(usage: MachineUsage | undefined): readonly UsageMeterRow[] | undefined {
  if (usage === undefined) return undefined;

  return [
    usageRow(MACHINES_PAGE_WORDS.CPU, usage.cpu),
    usageRow(MACHINES_PAGE_WORDS.MEMORY, usage.memory),
  ];
}

function machineDetail(machine: WorkspaceMachine, thisMac: ThisMac): string {
  const platform = DEVICE_PLATFORM_NAME[machine.platform];
  const listed = { deviceId: machine.id, name: machine.name };

  return isThisMac(listed, thisMac) ? `${THIS_MAC} · ${platform}` : platform;
}

function openPullRequest(tasks: TasksControl, taskId: string, url: string | undefined): void {
  const address = url === undefined ? undefined : pullRequestAddressOf(url);

  if (address !== undefined) tasks.onShowPanelTab(taskId, changesTab(address));
}

function showAgent(tasks: TasksControl, agent: RunningAgent): void {
  const { taskId } = agent;

  if (taskId === null) {
    tasks.placeLeave.arrive(() => tasks.agentView.onOpen(agent.id), NOTHING);

    return;
  }

  tasks.onShowAgent(taskId, agent.id);
}

function MachineAgentRowSkeleton(): React.JSX.Element {
  return <TaskRowSkeleton cells={AGENT_ROW_CELLS} name={AGENT_ROW_SKELETON_WIDTH} content={{}} />;
}

function MachineAgentRow({
  running,
  tasks,
  agents,
  more,
  pending,
}: {
  running: RunningAgent;
  tasks: TasksControl;
  agents: AgentsControl;
  more: boolean;
  pending: boolean;
}): React.JSX.Element | null {
  const agent = useTaskListRow(useTaskListCollections().agents, running.id);
  const pullRequest = useListedPullRequest(running.id);

  if (agent === undefined) return pending ? <MachineAgentRowSkeleton /> : null;

  const at = agentLastMovedAt(agent);
  const pullRequests = new Map(pullRequest === undefined ? [] : [[agent.id, pullRequest]]);
  const { taskId } = running;

  const subject = listedRowSubject(agent, at, {
    models: agents.models,
    me: tasks.me,
    pullRequests,
  });

  return (
    <AgentListRow
      agent={agent}
      agents={agents}
      shown={tasks.shown}
      subject={subject}
      at={at}
      card={<AgentCard subject={subject} models={agents.models} />}
      pullRequest={pullRequest}
      chosen={undefined}
      more={more}
      runsOn={false}
      onPress={() => showAgent(tasks, running)}
      onOpenPullRequest={() => {
        if (taskId !== null) openPullRequest(tasks, taskId, pullRequest?.url);
      }}
    />
  );
}

function RunningAgents({
  machine,
  tasks,
  agents,
}: {
  machine: WorkspaceMachine;
  tasks: TasksControl;
  agents: AgentsControl;
}): React.JSX.Element | null {
  const running = machine.running ?? NO_RUNNING;
  const ids = useMemo(() => running.map((agent) => agent.id), [running]);
  const pending = useAgentsPending(ids);
  const more = !useCoarsePointer();

  if (running.length === 0) return null;

  return (
    <ReplayMask>
      <TaskRows label={MACHINES_PAGE_WORDS.RUNNING_LIST} cells={AGENT_ROW_CELLS} more={more}>
        {running.map((agent) => (
          <MachineAgentRow
            key={agent.id}
            running={agent}
            tasks={tasks}
            agents={agents}
            more={more}
            pending={pending}
          />
        ))}
      </TaskRows>
    </ReplayMask>
  );
}

function MachineEntry({
  machine,
  thisMac,
  current,
  tasks,
  agents,
}: {
  machine: WorkspaceMachine;
  thisMac: ThisMac;
  current: boolean;
  tasks: TasksControl;
  agents: AgentsControl;
}): React.JSX.Element {
  const count = machine.runningCount ?? machine.running?.length ?? 0;
  const standing = machine.online ? DEVICE_STANDING.ONLINE : DEVICE_STANDING.OFFLINE;

  return (
    <MachineCard
      mark={<DeviceStandingGlyph device={machine} standing={standing} />}
      name={machine.name}
      detail={machineDetail(machine, thisMac)}
      usage={machine.online && current ? usageRows(machine.usage) : undefined}
      section={{
        title: MACHINES_PAGE_WORDS.RUNNING,
        count: count === 0 ? MACHINES_PAGE_WORDS.NONE_RUNNING : countWords(count, TERM.AGENT),
      }}
    >
      <RunningAgents machine={machine} tasks={tasks} agents={agents} />
    </MachineCard>
  );
}

function MachinesHead({
  room,
  phoneStart,
}: {
  room: ShellRoom;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  return room === SHELL_ROOM.NARROW ? (
    <PhoneHead
      place="machines"
      start={phoneStart}
      title={MACHINES_WORDS}
      titleReplayUnmasked
      end={null}
    />
  ) : (
    <Toolbar title={MACHINES_WORDS} titleReplayUnmasked />
  );
}

export function MachinesPage({
  tasks,
  room,
  phoneStart,
}: {
  tasks: TasksControl;
  room: ShellRoom;
  phoneStart: React.ReactNode;
}): React.JSX.Element {
  const read = useWorkspaceMachines(tasks.workspace?.id);
  const directory = useWorkspaceDirectory(tasks.workspace);
  const thisMac = useThisMac();
  const openSettings = useOpenSettings();
  const queryClient = useQueryClient();

  const agents: AgentsControl = {
    ...placeAgents(tasks.agents),
    readAgent: (agentId: string) => readAgentById(queryClient, agentId),
  };

  const readerId = directory.readerId ?? tasks.me;

  const nameOf = (userId: string) =>
    directory.members?.find((member) => member.userId === userId)?.name ??
    MACHINES_PAGE_WORDS.TEAMMATE;

  const groups = machineGroups(read.machines, readerId, nameOf);

  return (
    <CollectionPage
      frame={PAGE_FRAME.TOOLBAR}
      label={MACHINES_WORDS}
      toolbar={<MachinesHead room={room} phoneStart={phoneStart} />}
      state={pageState(read)}
      loadingLabel={loadingWords(TERM.MACHINE.many)}
      skeleton={<MachineCardGridSkeleton count={SKELETON_CARDS} />}
      error={
        <ErrorState
          failure={unreadShown(FAILURE_SURFACE.WORKSPACE_MACHINES_READ)}
          onRetry={read.retry}
          placement={ERROR_STATE_PLACEMENT.CENTERED}
        >
          {MACHINES_PAGE_WORDS.UNREAD}
        </ErrorState>
      }
      empty={
        <EmptyState
          icon={<EntityGlyph kind={ENTITY_KIND.MACHINE} />}
          action={{
            label: MACHINES_PAGE_WORDS.ADD,
            onClick: () => openSettings({ page: SETTINGS_VIEW.HOSTS }),
          }}
        >
          {MACHINES_PAGE_WORDS.EMPTY}
        </EmptyState>
      }
    >
      {read.failed ? (
        <ErrorState
          failure={unreadShown(FAILURE_SURFACE.WORKSPACE_MACHINES_READ)}
          onRetry={read.retry}
        >
          {REFRESH_FAILED_WORDS}
        </ErrorState>
      ) : null}
      {groups.map((group) => (
        <PersonSectionFrame
          key={group.userId}
          label={group.title}
          title={group.title}
          glyph={
            <ReplayMask>
              <ActorMark
                actor={personActor(group, directory.members, readerId, directory.former)}
                size={ACTOR_SIZE.MARK}
              />
            </ReplayMask>
          }
          count={group.machines.length}
          noun={TERM.MACHINE}
        >
          <MachineCardGrid label={group.title}>
            {group.machines.map((machine) => (
              <MachineEntry
                key={machine.id}
                machine={machine}
                thisMac={thisMac}
                current={!read.failed}
                tasks={tasks}
                agents={agents}
              />
            ))}
          </MachineCardGrid>
        </PersonSectionFrame>
      ))}
    </CollectionPage>
  );
}
