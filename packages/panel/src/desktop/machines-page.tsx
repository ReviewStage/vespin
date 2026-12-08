import { DEVICE_PLATFORM_NAME } from "@repo/features/device-platform";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { isThisMac, THIS_MAC, type ThisMac } from "@repo/features/machine-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { countWords, REFRESH_FAILED_WORDS, readingWords, TERM } from "@repo/features/words";
import type { WorkspaceMachine } from "@repo/features/workspace-wire";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import {
  COLLECTION_STATE,
  CollectionPage,
  type CollectionState,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  LIST_DENSITY,
  LIST_INSET,
  List,
  ListRow,
  MachineCard,
  MachineCardGrid,
  MachineCardGridSkeleton,
  PAGE_FRAME,
  STATUS_TONE,
  Toolbar,
} from "@repo/ui";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { unreadShown } from "../failure-report.js";
import { MACHINES_WORDS } from "../history-titles.js";
import { useThisMac } from "../machine-name.js";
import { useWorkspaceDirectory } from "../member-directory.js";
import { useOpenSettings } from "../open-settings.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { DeviceGlyph } from "../tasks/runs-on.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useWorkspaceMachines } from "../tasks/workspace-machines.js";
import { PersonSectionFrame } from "./person-frame.js";
import { PhoneHead } from "./phone-head.js";

const MACHINES_PAGE_WORDS = {
  YOURS: "Your machines",
  TEAMMATE: "A teammate",
  RUNNING: "Running",
  NONE_RUNNING: "None",
  ONLINE: "Online",
  OFFLINE: "Offline",
  RUNNING_LIST: "Running agents",
  UNREAD: "The workspace's machines couldn't be read.",
  EMPTY: "No machines are connected to this workspace yet.",
  ADD: "Add a machine",
} as const;

const SKELETON_CARDS = 3;

const NOTHING = (): void => undefined;

interface MachineGroup {
  readonly userId: string;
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
    title: userId === readerId ? MACHINES_PAGE_WORDS.YOURS : nameOf(userId),
    machines: machines.filter((machine) => machine.userId === userId),
  }));

  return groups.toSorted((one, other) => {
    if (one.userId === readerId) return -1;

    if (other.userId === readerId) return 1;

    return one.title.localeCompare(other.title);
  });
}

function machineDetail(machine: WorkspaceMachine, thisMac: ThisMac): string {
  const platform = DEVICE_PLATFORM_NAME[machine.platform];
  const listed = { deviceId: machine.id, name: machine.name };

  return isThisMac(listed, thisMac) ? `${THIS_MAC} · ${platform}` : platform;
}

function RunningAgents({
  machine,
  tasks,
}: {
  machine: WorkspaceMachine;
  tasks: TasksControl;
}): React.JSX.Element | null {
  const running = machine.running ?? [];

  if (running.length === 0) return null;

  return (
    <List
      label={MACHINES_PAGE_WORDS.RUNNING_LIST}
      inset={LIST_INSET.ROW}
      density={LIST_DENSITY.COMPACT}
    >
      {running.map((agent) => (
        <ListRow
          key={agent.id}
          leading={<EntityGlyph kind={ENTITY_KIND.AGENT} />}
          title={agent.name}
          titleReplayMasked
          onPress={() => {
            const { taskId } = agent;

            if (taskId === null) {
              tasks.placeLeave.arrive(() => tasks.agentView.onOpen(agent.id), NOTHING);

              return;
            }

            tasks.onShowAgent(taskId, agent.id);
          }}
        />
      ))}
    </List>
  );
}

function MachineEntry({
  machine,
  thisMac,
  tasks,
}: {
  machine: WorkspaceMachine;
  thisMac: ThisMac;
  tasks: TasksControl;
}): React.JSX.Element {
  const count = machine.runningCount ?? machine.running?.length ?? 0;

  return (
    <MachineCard
      mark={<DeviceGlyph device={machine} />}
      name={machine.name}
      state={
        machine.online
          ? { tone: STATUS_TONE.COMPLETE, words: MACHINES_PAGE_WORDS.ONLINE }
          : { tone: STATUS_TONE.NEUTRAL, words: MACHINES_PAGE_WORDS.OFFLINE }
      }
      detail={machineDetail(machine, thisMac)}
      section={{
        title: MACHINES_PAGE_WORDS.RUNNING,
        count: count === 0 ? MACHINES_PAGE_WORDS.NONE_RUNNING : countWords(count, TERM.AGENT),
      }}
    >
      <RunningAgents machine={machine} tasks={tasks} />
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
      loadingLabel={readingWords(TERM.MACHINE.many)}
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
          count={group.machines.length}
          noun={TERM.MACHINE}
        >
          <MachineCardGrid label={group.title}>
            {group.machines.map((machine) => (
              <MachineEntry key={machine.id} machine={machine} thisMac={thisMac} tasks={tasks} />
            ))}
          </MachineCardGrid>
        </PersonSectionFrame>
      ))}
    </CollectionPage>
  );
}
