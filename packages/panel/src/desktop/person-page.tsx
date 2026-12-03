import type { AgentPullRequest, ListedAgent } from "@repo/features/agent-wire";
import { DEVICE_STANDING } from "@repo/features/agent-wire";
import {
  automationOwner,
  automationRunStanding,
  automationTriggerText,
} from "@repo/features/automation-list-model";
import { AUTOMATION_SCOPE, type AutomationSummary } from "@repo/features/automation-wire";
import { automationNextText } from "@repo/features/automation-words";
import { DEVICE_PLATFORM_NAME } from "@repo/features/device-platform";
import { waitsOnReaderNow } from "@repo/features/inbox-list-model";
import { inboxWaitsOn } from "@repo/features/inbox-wire";
import { LINK_DESTINATION, linkOf, pullRequestAddressOf } from "@repo/features/link-grammar";
import { machineName, type ThisMac } from "@repo/features/machine-name";
import {
  agentStarter,
  PERSON_TASKS_SHOWN,
  type PersonAgent,
  type PersonCounted,
  type PersonCounts,
  personCounts,
  personHeld,
  personPage,
  personPageEmpty,
  personRef,
} from "@repo/features/person-page-model";
import {
  PERSON_PAGE_WORDS,
  PERSON_SECTION_WORDS,
  personWords,
} from "@repo/features/person-page-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ASSIGNED_TO } from "@repo/features/task-list-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { type Noun, readingWords, TERM } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import { type WorkspaceMachine, workspaceOfSlug } from "@repo/features/workspace-wire";
import type { AppPersonPage } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import { SETTINGS_SECTION, SETTINGS_VIEW } from "@repo/settings/settings-views";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BUTTON_VARIANT,
  Button,
  DetailPage,
  ErrorState,
  Fill,
  GAP,
  type GroupFold,
  LIST_INSET,
  List,
  ListRow,
  MoreButton,
  moreLabel,
  NOT_FOUND_THING,
  NOTE_LINE_LOOK,
  NoteLine,
  NotFound,
  OneLine,
  PAGE_FRAME,
  RowHint,
  RowHintOptions,
  ShowMoreRow,
  STATUS_TONE,
  Stack,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  type ToolbarPickUp,
  useMenu,
  useMinute,
  usePageScroll,
  VirtualTaskRows,
  VisuallyHidden,
} from "@repo/ui";
import {
  ACTOR_KIND,
  type Actor,
  actorName,
  personActor,
  ROLE_WORDS,
  SOMEONE_REASON,
} from "@repo/ui/actor-model";
import { land } from "@repo/ui/landed";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { changesTab } from "@repo/ui/tab-strip-model";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ListFilterIcon, MailIcon, UsersIcon } from "lucide-react";
import { memo, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { ACTOR_SIZE, ActorMark, AutomationCard, automationActor, YouBadge } from "../actor-ref.js";
import { useCoarsePointer } from "../coarse-pointer.js";
import { useCopyToast } from "../copy-feedback.js";
import { LinkWorkspaceProvider, linkItems, useLinkItems, useOpenInTab } from "../copy-link-item.js";
import { readFailedShown, unreadShown } from "../failure-report.js";
import { useFindOpen } from "../find-in-tab.js";
import { focusSeek } from "../focus-seek.js";
import {
  personMachinesQuery,
  personMachinesRetryMutation,
  personPageQuery,
  personPageRetryMutation,
  useHeld,
} from "../live-reads.js";
import { useThisMac } from "../machine-name.js";
import { MemberDirectory, useMemberDirectory } from "../member-directory.js";
import { useOpenSettings } from "../open-settings.js";
import { useAutomationsDoor } from "../places/routed-doors.js";
import type { PersonLanding } from "../places/routed-exits.js";
import { centerWithin, scrollerOf } from "../scroll-within.js";
import { useShortcutTargetsOf } from "../shortcut-target.js";
import { usePhoneRoom } from "../stage-room.js";
import { stateEndMark } from "../state-glyph.js";
import { useSteadyDoor, useSteadyList } from "../steady-door.js";
import { useTaskListCollections, useTaskListRow, useTasksAbout } from "../task-list-collections.js";
import { AgentCard, listedRowSubject } from "../tasks/agent-ref.js";
import { AUTOMATIONS_PAGE } from "../tasks/automations-place.js";
import { HOME_ROW_CONTEXT, HOME_ROW_META, HOME_ROW_PICTURE } from "../tasks/home-row.js";
import { InboxItemRows } from "../tasks/inbox-item-rows.js";
import { InboxListSkeleton } from "../tasks/inbox-list.js";
import { DeviceStandingGlyph, STANDING_WORDS } from "../tasks/runs-on.js";
import { type AgentsControl, placeAgents, readAgentById } from "../tasks/use-agents.js";
import { useUnreadTasks } from "../tasks/use-task-looks.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useWaitingItems, type WaitingItems } from "../tasks/use-waiting-items.js";
import {
  agentTaskIds,
  useAgentsStartedBy,
  useListedAgentPullRequests,
} from "../tasks/use-workspace-agents.js";
import { useManagerAgents, useWorkspaceManagers } from "../tasks/workspace-managers.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";
import { usePersonRoute } from "../workspace-routes.js";
import { ActionMenu, type MenuAction, rowMenu } from "./action-menu.js";
import { AGENT_ROW_CELLS, AGENT_ROW_LOOK, AgentListRow } from "./agent-list-row.js";
import { useAgentsSelection } from "./agents-selection.js";
import { AutomationListRow } from "./automation-list-row.js";
import { STANDING_GLYPH } from "./automation-runs-panel.js";
import { ManagerRow } from "./manager-row.js";

import {
  PERSON_SECTION_FOLD,
  PersonBody,
  PersonLineSkeleton,
  PersonReadingSkeleton,
  PersonSectionFrame,
  PersonTitle,
  PersonTitleSkeleton,
  PersonTop,
  PROFILE,
  RowsSkeleton,
  SectionSkeleton,
} from "./person-frame.js";
import type { TaskHeadBack } from "./phone-head.js";
import { PhoneBack, PhoneHead, phoneBar, phoneFindGroups } from "./phone-head.js";
import { RecentTasks, RecentTasksSkeleton } from "./recent-tasks.js";
import { useTaskListView } from "./task-list-view.js";
import type { ChosenRows } from "./tasks-selection.js";
import { useAutomations } from "./use-automations.js";

function headLine(person: Actor): ReactNode {
  if (person.kind === ACTOR_KIND.PERSON) {
    const role = person.role === undefined ? undefined : ROLE_WORDS[person.role];

    const email =
      person.email === undefined || person.email === "" ? undefined : (
        <ReplayMask>{person.email}</ReplayMask>
      );

    if (role !== undefined && email !== undefined) {
      return (
        <>
          {role} · {email}
        </>
      );
    }

    return role ?? email;
  }

  if (person.kind === ACTOR_KIND.SOMEONE && person.reason === SOMEONE_REASON.FORMER) {
    return PERSON_PAGE_WORDS.FORMER;
  }

  return PERSON_PAGE_WORDS.OUTSIDE;
}

function headName(person: Actor): string {
  return person.kind === ACTOR_KIND.PERSON ? person.name : actorName(person);
}

function PersonSection({
  title,
  count,
  noun,
  fold = PERSON_SECTION_FOLD,
  children,
}: {
  title: string;
  count: number;
  noun: Noun;
  fold?: GroupFold | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <PersonSectionFrame label={title} title={title} count={count} noun={noun} fold={fold}>
      <List label={title} inset={LIST_INSET.ROW}>
        {children}
      </List>
    </PersonSectionFrame>
  );
}

const ITEMS_NOT_READ = "Some inbox items could not be read.";

const AUTOMATION_THING = "Automation";

const AUTOMATION_NOUN = { one: "automation", many: "automations" } as const satisfies Noun;

function AgentRow({
  each,
  tasks,
  agents,
  pullRequests,
  more,
  chosen,
  place,
}: {
  each: PersonAgent;
  tasks: TasksControl;
  agents: AgentsControl;
  pullRequests: ReadonlyMap<string, AgentPullRequest>;
  more: boolean;
  chosen: ChosenRows | undefined;
  place: VirtualRowPlace;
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
      chosen={chosen}
      place={place}
      more={more}
      onPress={() => tasks.onShowAgent(task.id, agent.id)}
      onOpenPullRequest={() => {
        const url = pullRequests.get(agent.id)?.url;
        const address = url === undefined ? undefined : pullRequestAddressOf(url);

        if (address !== undefined) tasks.onShowPanelTab(task.id, changesTab(address));
      }}
    />
  );
}

function useHeldAgents(list: readonly PersonAgent[]): readonly PersonAgent[] {
  const held = useRef<ReadonlyMap<string, PersonAgent>>(new Map());

  const kept = list.map((each) => {
    const was = held.current.get(each.agent.id);

    return was !== undefined &&
      was.agent === each.agent &&
      was.at === each.at &&
      was.task.id === each.task.id
      ? was
      : each;
  });

  held.current = new Map(kept.map((each) => [each.agent.id, each]));

  return useSteadyList(kept);
}

const AGENT_ROWS_FIT = {};

const PersonAgentsSection = memo(function PersonAgentsSection({
  title,
  agents,
  count = agents.length,
  tasks,
  pullRequests,
}: {
  title: string;
  agents: readonly PersonAgent[];
  count?: number;
  tasks: TasksControl;
  pullRequests: ReadonlyMap<string, AgentPullRequest>;
}): React.JSX.Element {
  const keys = useMemo(() => agents.map(({ agent }) => agent.id), [agents]);
  const { scroller, shiftedBy } = usePageScroll();
  const finding = useFindOpen();
  const more = !useCoarsePointer();
  const queryClient = useQueryClient();

  const control: AgentsControl = {
    ...placeAgents(tasks.agents),
    readAgent: (agentId: string) => readAgentById(queryClient, agentId),
  };

  const selection = useAgentsSelection(
    control,
    agents.map(({ agent }) => agent),
    tasks.shown,
  );

  return (
    <PersonSectionFrame
      label={title}
      title={title}
      count={count}
      noun={TERM.AGENT}
      fold={PERSON_SECTION_FOLD}
    >
      <ReplayMask>
        <VirtualTaskRows
          id={selection.regionId}
          label={title}
          cells={AGENT_ROW_CELLS}
          more={more}
          selection={{ selected: selection.selected, onChange: selection.onChange }}
          scroller={scroller}
          shiftedBy={shiftedBy}
          keys={keys}
          overscan={finding ? keys.length : undefined}
          fit={AGENT_ROWS_FIT}
        >
          {(index, place) => {
            const each = agents[index];

            return each === undefined ? null : (
              <AgentRow
                key={each.agent.id}
                each={each}
                tasks={tasks}
                agents={control}
                pullRequests={pullRequests}
                more={more}
                chosen={selection.chosenOf(each.agent.id)}
                place={place}
              />
            );
          }}
        </VirtualTaskRows>
      </ReplayMask>
      {selection.dialog}
    </PersonSectionFrame>
  );
});

function PersonManagerRow({
  handed,
  tasks,
  agents,
  more,
  chosen,
  place,
}: {
  handed: ListedAgent;
  tasks: TasksControl;
  agents: AgentsControl;
  more: boolean;
  chosen: ChosenRows | undefined;
  place: VirtualRowPlace;
}): React.JSX.Element {
  const agent = useTaskListRow(useTaskListCollections().agents, handed.id) ?? handed;

  return (
    <ManagerRow
      agent={agent}
      agents={agents}
      me={tasks.me}
      shown={tasks.shown}
      more={more}
      current={false}
      chosen={chosen}
      place={place}
      look={AGENT_ROW_LOOK.LIST}
      onOpen={tasks.agentView.onOpen}
    />
  );
}

const PersonManagersSection = memo(function PersonManagersSection({
  managers,
  tasks,
}: {
  managers: readonly ListedAgent[];
  tasks: TasksControl;
}): React.JSX.Element {
  const title = PERSON_PAGE_WORDS.MANAGERS;
  const keys = useMemo(() => managers.map(({ id }) => id), [managers]);
  const { scroller, shiftedBy } = usePageScroll();
  const finding = useFindOpen();
  const more = !useCoarsePointer();
  const control = useManagerAgents(tasks.agents);
  const selection = useAgentsSelection(control, managers, tasks.shown);

  return (
    <PersonSectionFrame
      label={title}
      title={title}
      count={managers.length}
      noun={TERM.MANAGER}
      fold={PERSON_SECTION_FOLD}
    >
      <ReplayMask>
        <VirtualTaskRows
          id={selection.regionId}
          label={title}
          cells={AGENT_ROW_CELLS}
          more={more}
          selection={{ selected: selection.selected, onChange: selection.onChange }}
          scroller={scroller}
          shiftedBy={shiftedBy}
          keys={keys}
          overscan={finding ? keys.length : undefined}
          fit={AGENT_ROWS_FIT}
        >
          {(index, place) => {
            const handed = managers[index];

            return handed === undefined ? null : (
              <PersonManagerRow
                key={handed.id}
                handed={handed}
                tasks={tasks}
                agents={control}
                more={more}
                chosen={selection.chosenOf(handed.id)}
                place={place}
              />
            );
          }}
        </VirtualTaskRows>
      </ReplayMask>
      {selection.dialog}
    </PersonSectionFrame>
  );
});

const PERSON = PERSON_PAGE_WORDS.PERSON;

function linkWorkspaceOf(tasks: TasksControl, standing: string | undefined): string | undefined {
  const theirs = standing === undefined ? undefined : workspaceOfSlug(tasks.workspaces, standing);
  const home = theirs ?? tasks.workspace;

  return home?.slug ?? home?.id;
}

function PersonActions({
  tasks,
  userId,
  person,
  shared,
  onShowTasks,
  phone = false,
}: {
  tasks: TasksControl;
  userId: string;
  person: Actor;
  shared: boolean;
  onShowTasks: () => void;
  phone?: boolean;
}): React.JSX.Element {
  const openSettings = useOpenSettings();
  const standing = usePersonRoute().workspace;
  const copy = useCopyToast();
  useShortcutTargetsOf(APP_COMMAND.COPY_LINK);
  const menu = useMenu(tasks.shown);
  const member = person.kind === ACTOR_KIND.PERSON ? person : undefined;
  const you = member?.you === true;
  const { workspace } = tasks;

  const manages =
    member?.role !== undefined && workspace !== undefined && managesWorkspace(workspace);

  const email = member?.email;
  const slug = linkWorkspaceOf(tasks, standing);

  const link =
    slug === undefined ? undefined : linkOf({ kind: LINK_DESTINATION.PERSON, userId }, slug);

  const showTasks = personWords(PERSON_SECTION_WORDS.SHOW_TASKS, you);

  const copies = [
    ...(link === undefined ? [] : linkItems(copy, link)),
    ...(email === undefined
      ? []
      : [
          {
            label: PERSON_PAGE_WORDS.COPY_EMAIL,
            icon: <MailIcon />,
            onSelect: () => copy(email, PERSON_PAGE_WORDS.EMAIL_COPIED),
          },
        ]),
  ];

  const actions: MenuAction[][] = [
    ...(copies.length === 0 ? [] : [copies]),
    ...(phone && shared
      ? [[{ label: showTasks, icon: <ListFilterIcon />, onSelect: onShowTasks }]]
      : []),
    ...(workspace === undefined || !manages
      ? []
      : [
          [
            {
              label: PERSON_PAGE_WORDS.MANAGE,
              icon: <UsersIcon />,
              onSelect: () =>
                openSettings({
                  page: SETTINGS_VIEW.WORKSPACE,
                  workspaceId: workspace.id,
                  section: SETTINGS_SECTION.MEMBERS,
                }),
            },
          ],
        ]),
  ];

  return (
    <>
      {shared && !phone ? (
        <Button variant={BUTTON_VARIANT.QUIET} icon={<ListFilterIcon />} onClick={onShowTasks}>
          {showTasks}
        </Button>
      ) : null}
      {actions.length === 0 && !phone ? null : (
        <>
          <MoreButton thing={PERSON} {...menu.trigger()} />
          {menu.drawn === undefined ? null : (
            <ActionMenu
              label={moreLabel(PERSON)}
              replayUnmasked
              menu={menu.drawn}
              groups={phone ? [...phoneFindGroups(), ...actions] : actions}
              onClose={menu.close}
            />
          )}
        </>
      )}
    </>
  );
}

interface PersonAutomations {
  readonly automations: readonly AutomationSummary[];
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
}

function usePersonAutomations(workspaceId: string | undefined, userId: string): PersonAutomations {
  const { read, reload } = useAutomations(workspaceId);

  const theirs = useMemo(
    () =>
      read === undefined || "failure" in read
        ? []
        : read.automations.filter(
            (automation) =>
              automation.creatorId === userId &&
              automationOwner(automation) === AUTOMATION_SCOPE.WORKSPACE,
          ),
    [read, userId],
  );

  const none = { automations: [], reading: false, failed: false, onRetry: reload };

  if (workspaceId === undefined) return none;

  if (read === undefined) return { ...none, reading: true };

  if ("failure" in read) return { ...none, failed: true };

  return { ...none, automations: theirs };
}

function AutomationRow({
  automation,
  workspaceName,
  now,
  onOpen,
}: {
  automation: AutomationSummary;
  workspaceName: string | undefined;
  now: number;
  onOpen: () => void;
}): React.JSX.Element {
  const trigger = automationTriggerText(automation.trigger, automation.repositories ?? []);
  const state = STANDING_GLYPH[automationRunStanding(automation.lastRun)];
  const nextWords = automationNextText(automation, now);
  const links = useLinkItems()({ kind: LINK_DESTINATION.AUTOMATION, automationId: automation.id });

  const openInTab = useOpenInTab()({
    kind: LINK_DESTINATION.AUTOMATION,
    automationId: automation.id,
  });

  const coarse = useCoarsePointer();

  return (
    <RowHintOptions card={<AutomationCard automation={automation} workspaceName={workspaceName} />}>
      <ListRow
        leading={
          <span className={HOME_ROW_PICTURE}>
            <ActorMark actor={automationActor(automation)} />
          </span>
        }
        title={automation.name}
        titleReplayMasked
        meta={
          <span className={HOME_ROW_META}>
            <OneLine className={HOME_ROW_CONTEXT} words={trigger}>
              <ReplayMask>{trigger}</ReplayMask>
            </OneLine>
            {stateEndMark(state, true)}
            {nextWords === undefined ? null : (
              <Text
                as={TEXT_ELEMENT.SPAN}
                variant={TEXT_VARIANT.CAPTION}
                tone={TEXT_TONE.MUTED}
                truncate
              >
                <ReplayUnmask>{nextWords}</ReplayUnmask>
              </Text>
            )}
          </span>
        }
        hint={{ Hint: RowHint, label: automation.name }}
        onPress={onOpen}
        onOpenInTab={openInTab}
        menu={links.length === 0 ? undefined : rowMenu(AUTOMATION_THING, [links], undefined, true)}
        more={!coarse}
      />
    </RowHintOptions>
  );
}

function ListedAutomationRows({
  automations,
  tasks,
  now,
  onOpen,
}: {
  automations: readonly AutomationSummary[];
  tasks: TasksControl;
  now: number;
  onOpen: (automation: AutomationSummary) => void;
}): React.JSX.Element {
  const phone = usePhoneRoom();

  const { managers } = useWorkspaceManagers(
    tasks.workspace?.id,
    tasks.signedIn,
    tasks.agentsCarried,
  );

  return (
    <>
      {automations.map((automation) => (
        <AutomationListRow
          key={automation.id}
          automation={automation}
          workspace={tasks.workspace}
          managers={managers}
          now={now}
          narrow={phone}
          onOpen={() => onOpen(automation)}
        />
      ))}
    </>
  );
}

function AutomationRows({
  automations,
  tasks,
  now,
}: {
  automations: readonly AutomationSummary[];
  tasks: TasksControl;
  now: number;
}): React.JSX.Element {
  const door = useAutomationsDoor(tasks);
  const unified = useWorkspaceExperiment(tasks.workspace?.id, EXPERIMENT.UNIFIED_SURFACES);

  const open = (automation: AutomationSummary) =>
    door.open({ kind: AUTOMATIONS_PAGE.EDIT, automationId: automation.id });

  if (unified) {
    return <ListedAutomationRows automations={automations} tasks={tasks} now={now} onOpen={open} />;
  }

  return (
    <>
      {automations.map((automation) => (
        <AutomationRow
          key={automation.id}
          automation={automation}
          workspaceName={tasks.workspace?.name}
          now={now}
          onOpen={() => open(automation)}
        />
      ))}
    </>
  );
}

const MACHINES_TITLE = "Machines";

const MACHINE_NOUN = { one: "machine", many: "machines" } as const satisfies Noun;

interface PersonMachines {
  readonly machines: readonly WorkspaceMachine[];
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
}

function usePersonMachines(workspaceId: string | undefined, userId: string): PersonMachines {
  const held = useHeld(personMachinesQuery(workspaceId, userId));
  const { mutate: retryHeld } = useMutation(personMachinesRetryMutation());
  const none = { machines: [], reading: false, failed: false, onRetry: () => undefined };

  if (workspaceId === undefined) return none;
  const machines = heldValue(held);
  const onRetry = () => retryHeld({ workspaceId, userId });

  if (machines !== undefined) return { ...none, machines, onRetry };

  return held.standing === HELD_STANDING.NEVER_FAILED
    ? { ...none, failed: true, onRetry }
    : { ...none, reading: true, onRetry };
}

function useMachinesFold(landing: PersonLanding | undefined): GroupFold {
  const [open, setOpen] = useState(true);
  const ask = landing?.ask;

  useEffect(() => {
    if (ask !== undefined) setOpen(true);
  }, [ask]);

  return { open, onOpenChange: setOpen };
}

function machineRowId(machineId: string): string {
  return `person-machine-${machineId}`;
}

function useMachineLanding(
  machines: readonly WorkspaceMachine[],
  landing: PersonLanding | undefined,
): void {
  const landed = useRef<number | undefined>(undefined);
  const machineId = landing?.machineId;
  const ask = landing?.ask;
  const drawn = machineId !== undefined && machines.some((machine) => machine.id === machineId);

  useEffect(() => {
    if (!drawn || machineId === undefined || landed.current === ask) return undefined;
    landed.current = ask;

    return focusSeek({
      find: () => document.getElementById(machineRowId(machineId)),
      act: (row) => {
        const scroller = scrollerOf(row);

        if (scroller !== undefined) centerWithin(scroller, row);
        land(row);
      },
    });
  }, [drawn, machineId, ask]);
}

function MachineRow({
  machine,
  name,
}: {
  machine: WorkspaceMachine;
  name: string;
}): React.JSX.Element {
  const standing = machine.online ? DEVICE_STANDING.ONLINE : DEVICE_STANDING.OFFLINE;

  return (
    <ListRow
      id={machineRowId(machine.id)}
      leading={<DeviceStandingGlyph device={machine} standing={standing} hinted={false} />}
      title={name}
      titleReplayMasked
      meta={
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {DEVICE_PLATFORM_NAME[machine.platform]}
          <VisuallyHidden>{`, ${STANDING_WORDS[standing]}`}</VisuallyHidden>
        </Text>
      }
    />
  );
}

function MachineRows({
  machines,
  thisMac,
  landing,
}: {
  machines: readonly WorkspaceMachine[];
  thisMac: ThisMac;
  landing: PersonLanding | undefined;
}): React.JSX.Element {
  const listed = machines.map((machine) => ({ deviceId: machine.id, name: machine.name }));
  useMachineLanding(machines, landing);

  return (
    <>
      {machines.map((machine) => (
        <MachineRow
          key={machine.id}
          machine={machine}
          name={machineName({ deviceId: machine.id, name: machine.name }, listed, thisMac)}
        />
      ))}
    </>
  );
}

function PersonHeading({ person }: { person: Actor }): React.JSX.Element {
  return (
    <PersonTitle
      face={
        <ReplayMask>
          <ActorMark actor={person} size={ACTOR_SIZE.PAGE} />
        </ReplayMask>
      }
      name={<ReplayMask>{headName(person)}</ReplayMask>}
    />
  );
}

function PersonLine({ person }: { person: Actor }): React.ReactNode {
  const line = headLine(person);
  const you = person.kind === ACTOR_KIND.PERSON && person.you;

  if (!you) return line;

  return (
    <>
      <YouBadge />
      {line === undefined ? null : <> {line}</>}
    </>
  );
}

const PersonWaiting = memo(function PersonWaiting({
  title,
  listed,
  tasks,
  you,
}: {
  title: string;
  listed: WaitingItems["items"];
  tasks: TasksControl;
  you: boolean;
}): React.JSX.Element | null {
  if (listed.length === 0) return null;

  return (
    <PersonSectionFrame
      label={title}
      title={title}
      count={listed.length}
      noun={TERM.INBOX_ITEM}
      tone={you ? STATUS_TONE.ATTENTION : undefined}
      fold={PERSON_SECTION_FOLD}
    >
      <InboxItemRows label={title} listed={listed} tasks={tasks} needsYouShown={you} moves />
    </PersonSectionFrame>
  );
});

const PersonTasks = memo(function PersonTasks({
  title,
  listed,
  count,
  tasks,
  unread,
  onShowAll,
}: {
  title: string;
  listed: readonly TaskSummary[];
  count: number;
  tasks: TasksControl;
  unread: (task: TaskSummary) => boolean;
  onShowAll?: (() => void) | undefined;
}): React.JSX.Element | null {
  if (listed.length === 0) return null;

  return (
    <PersonSectionFrame
      label={title}
      title={title}
      count={count}
      noun={TERM.TASK}
      fold={PERSON_SECTION_FOLD}
    >
      <Stack gap={GAP.TIGHT}>
        <PersonTaskRows title={title} listed={listed} tasks={tasks} unread={unread} />
        {onShowAll === undefined ? null : (
          <ShowMoreRow more={count - PERSON_TASKS_SHOWN} shown={false} onToggle={onShowAll} />
        )}
      </Stack>
    </PersonSectionFrame>
  );
});

function PersonTaskRows({
  title,
  listed,
  tasks,
  unread,
}: {
  title: string;
  listed: readonly TaskSummary[];
  tasks: TasksControl;
  unread: (task: TaskSummary) => boolean;
}): React.JSX.Element {
  const shown = useMemo(() => listed.slice(0, PERSON_TASKS_SHOWN), [listed]);

  return (
    <ReplayMask>
      <RecentTasks
        tasks={tasks}
        label={title}
        listed={shown}
        unread={unread}
        onOpen={tasks.onSelect}
        face={false}
      />
    </ReplayMask>
  );
}

function sameCounts(one: PersonCounts, other: PersonCounts): boolean {
  return (
    one.assigned === other.assigned && one.created === other.created && one.agents === other.agents
  );
}

function usePersonPageAskedAgain(
  workspaceId: string | undefined,
  personId: string,
  held: PersonCounts,
): void {
  const { mutate: askAgain } = useMutation(personPageRetryMutation());

  const seen = useRef<{ workspaceId: string; personId: string; held: PersonCounts } | undefined>(
    undefined,
  );

  useEffect(() => {
    if (workspaceId === undefined) {
      seen.current = undefined;

      return;
    }

    const before = seen.current;
    seen.current = { workspaceId, personId, held };

    const moved =
      before !== undefined &&
      before.workspaceId === workspaceId &&
      before.personId === personId &&
      !sameCounts(before.held, held);

    if (moved) askAgain({ workspaceId, personId });
  }, [workspaceId, personId, held, askAgain]);
}

function heldCounted(
  page: AppPersonPage | undefined,
  held: PersonCounts,
): PersonCounted | undefined {
  return page === undefined ? undefined : { counts: page.counts, held };
}

const PERSON_PHONE_PLACE = "person-page";

function PersonColumn({
  tasks,
  userId,
  name: opened,
  staged,
  away,
}: {
  tasks: TasksControl;
  userId: string;
  name: string | undefined;
  staged: boolean;
  away: TaskHeadBack | undefined;
}): React.JSX.Element {
  const now = useMinute();
  const { workspace: standing, landing } = usePersonRoute();
  const [pickUp, setPickUp] = useState<ToolbarPickUp>({ name: "", shown: false });
  const liveAgents = useAgentsStartedBy(tasks.agentsCarried, { userId });
  const theirTaskIds = useMemo(() => agentTaskIds(liveAgents), [liveAgents]);

  const listed = useTasksAbout(tasks.typedNames, tasks.workspace?.id, {
    userId,
    taskIds: theirTaskIds,
  });

  const heldPage = useHeld(personPageQuery(tasks.workspace?.id, userId));

  const { members, readerId, former, refused, retry } = useMemberDirectory();
  const member = members?.find((each) => each.userId === userId);
  const known = opened === undefined ? undefined : { userId, name: opened };
  const left = former?.find((each) => each.userId === userId);
  const listedPullRequests = useListedAgentPullRequests(tasks.agentsCarried);
  const ref = personRef(userId, listed, liveAgents) ?? member ?? known ?? left;
  const person = personActor(ref, members, readerId, former);
  const taskView = useTaskListView(tasks.workspace?.id, staged);
  const memberCount = tasks.workspace?.memberCount;
  const shared = memberCount === undefined ? (members?.length ?? 0) > 1 : memberCount > 1;

  const showTasks = useSteadyDoor(() =>
    taskView.onAssignedTo(
      userId === tasks.me ? { kind: ASSIGNED_TO.ME } : { kind: ASSIGNED_TO.MEMBER, userId },
    ),
  );

  const workspaceId = tasks.workspace?.id;

  const page = useMemo(
    () => personPage(userId, listed, liveAgents, workspaceId),
    [userId, listed, liveAgents, workspaceId],
  );

  const working = useHeldAgents(page.working);
  const theirAgents = useHeldAgents(page.agents);
  const managers = useSteadyList(page.managers);
  const assigned = useSteadyList(page.assigned);
  const created = useSteadyList(page.created);
  const held = personHeld(page);

  const counts = personCounts(page, heldCounted(heldValue(heldPage), held));
  usePersonPageAskedAgain(workspaceId, userId, held);

  const pullRequests = useMemo(
    () => new Map((listedPullRequests ?? []).map((each) => [each.agentId, each.pullRequest])),
    [listedPullRequests],
  );

  const unread = useUnreadTasks({ staged });
  const you = userId === tasks.me;
  const waitingTitle = personWords(PERSON_SECTION_WORDS.WAITING, you);
  const theirAutomations = usePersonAutomations(tasks.workspace?.id, userId);
  const { automations } = theirAutomations;
  const theirMachines = usePersonMachines(tasks.workspace?.id, userId);
  const { machines } = theirMachines;
  const thisMac = useThisMac();
  const machinesFold = useMachinesFold(landing);
  const read = useWaitingItems(tasks);

  const waiting = useSteadyList(
    read.items.filter(
      ({ item }) =>
        (inboxWaitsOn(item)?.userId ?? agentStarter(liveAgents, item.agentId)) === userId &&
        (!you || waitsOnReaderNow(item, tasks.me, now)),
    ),
  );

  const unnamed = person.kind === ACTOR_KIND.SOMEONE && person.reason === SOMEONE_REASON.UNNAMED;

  if (unnamed && members !== undefined && former !== undefined) {
    return (
      <NotFound
        replayUnmasked
        thing={NOT_FOUND_THING.PERSON}
        bar={
          away === undefined
            ? {}
            : phoneBar({ place: PERSON_PHONE_PLACE, start: <PhoneBack back={away} />, end: null })
        }
      />
    );
  }

  const theirs = you ? "your" : "their";

  const note =
    refused && unnamed ? (
      <div className="home-note my-tight-gap">
        <ErrorState failure={unreadShown(FAILURE_SURFACE.PERSON_READ)} onRetry={retry}>
          {personWords(PERSON_SECTION_WORDS.UNREAD, you)}
        </ErrorState>
      </div>
    ) : unnamed ? (
      <PersonReadingSkeleton />
    ) : null;

  const actions = (
    <PersonActions
      tasks={tasks}
      userId={userId}
      person={person}
      shared={shared}
      onShowTasks={showTasks}
      phone={away !== undefined}
    />
  );

  const detail = (
    <ReplayUnmask>
      <DetailPage
        frame={PAGE_FRAME.PAGE}
        onPickUp={away === undefined ? undefined : setPickUp}
        title={
          unnamed ? (
            refused ? (
              PROFILE
            ) : (
              <PersonTitleSkeleton name={undefined} />
            )
          ) : (
            <PersonHeading person={person} />
          )
        }
        description={
          unnamed ? refused ? undefined : <PersonLineSkeleton /> : <PersonLine person={person} />
        }
        actions={away === undefined ? actions : undefined}
      >
        <PersonBody>
          <PersonTop>{note}</PersonTop>
          {tasks.listFailed ? (
            <div className="home-note my-tight-gap">
              <ErrorState
                failure={readFailedShown(FAILURE_SURFACE.PERSON_TASKS_READ, tasks.listFailure)}
                onRetry={tasks.onRetryList}
              >
                {`${you ? "Your" : "Their"} tasks could not be read.`}
              </ErrorState>
            </div>
          ) : !tasks.listRead && personPageEmpty(page) ? (
            <RecentTasksSkeleton
              label={readingWords(`${theirs} tasks`)}
              face={false}
              fold={PERSON_SECTION_FOLD}
            />
          ) : null}
          {managers.length === 0 ? null : (
            <PersonManagersSection managers={managers} tasks={tasks} />
          )}
          {working.length === 0 ? null : (
            <PersonAgentsSection
              title={PERSON_PAGE_WORDS.WORKING}
              agents={working}
              tasks={tasks}
              pullRequests={pullRequests}
            />
          )}
          {read.failed ? (
            <div className="home-note my-tight-gap">
              <ErrorState
                failure={unreadShown(FAILURE_SURFACE.PERSON_INBOX_READ)}
                onRetry={read.onRetry}
              >
                {ITEMS_NOT_READ}
              </ErrorState>
            </div>
          ) : waiting.length === 0 && read.reading ? (
            <SectionSkeleton fold={PERSON_SECTION_FOLD}>
              <InboxListSkeleton />
            </SectionSkeleton>
          ) : null}
          <PersonWaiting title={waitingTitle} listed={waiting} tasks={tasks} you={you} />
          <PersonTasks
            title={personWords(PERSON_SECTION_WORDS.ASSIGNED, you)}
            listed={assigned}
            count={counts.assigned}
            tasks={tasks}
            unread={unread}
            onShowAll={shared ? showTasks : undefined}
          />
          <PersonTasks
            title={personWords(PERSON_SECTION_WORDS.CREATED, you)}
            listed={created}
            count={counts.created}
            tasks={tasks}
            unread={unread}
          />
          {theirAgents.length === 0 ? null : (
            <PersonAgentsSection
              title={PERSON_PAGE_WORDS.AGENTS}
              agents={theirAgents}
              count={counts.agents}
              tasks={tasks}
              pullRequests={pullRequests}
            />
          )}
          {automations.length === 0 ? null : (
            <PersonSection title="Automations" count={automations.length} noun={AUTOMATION_NOUN}>
              <AutomationRows automations={automations} tasks={tasks} now={now} />
            </PersonSection>
          )}
          {theirAutomations.failed ? (
            <div className="home-note my-tight-gap">
              <ErrorState
                failure={unreadShown(FAILURE_SURFACE.PERSON_AUTOMATIONS_READ)}
                onRetry={theirAutomations.onRetry}
              >
                {`${you ? "Your" : "Their"} automations could not be read.`}
              </ErrorState>
            </div>
          ) : theirAutomations.reading ? (
            <RowsSkeleton label={readingWords(`${theirs} automations`)} />
          ) : null}
          {machines.length === 0 ? null : (
            <PersonSection
              title={MACHINES_TITLE}
              count={machines.length}
              noun={MACHINE_NOUN}
              fold={machinesFold}
            >
              <MachineRows
                machines={machines}
                thisMac={you ? thisMac : undefined}
                landing={landing}
              />
            </PersonSection>
          )}
          {theirMachines.failed ? (
            <div className="home-note my-tight-gap">
              <ErrorState
                failure={unreadShown(FAILURE_SURFACE.PERSON_MACHINES_READ)}
                onRetry={theirMachines.onRetry}
              >
                {`${you ? "Your" : "Their"} machines could not be read.`}
              </ErrorState>
            </div>
          ) : theirMachines.reading ? (
            <RowsSkeleton label={readingWords(`${theirs} machines`)} />
          ) : null}
          {unnamed ||
          !tasks.listRead ||
          read.failed ||
          read.reading ||
          theirAutomations.failed ||
          theirAutomations.reading ||
          theirMachines.failed ||
          theirMachines.reading ? null : personPageEmpty(page) &&
            waiting.length === 0 &&
            automations.length === 0 &&
            machines.length === 0 ? (
            <div className="home-note my-tight-gap">
              <NoteLine look={NOTE_LINE_LOOK.INSET}>
                {personWords(PERSON_SECTION_WORDS.NOTHING, you)}
              </NoteLine>
            </div>
          ) : null}
        </PersonBody>
      </DetailPage>
    </ReplayUnmask>
  );

  const linked = (
    <LinkWorkspaceProvider value={linkWorkspaceOf(tasks, standing)}>{detail}</LinkWorkspaceProvider>
  );

  if (away === undefined) return linked;

  return (
    <Fill className="person-phone">
      <PhoneHead
        place={PERSON_PHONE_PLACE}
        start={<PhoneBack back={away} />}
        pickUp={pickUp}
        end={actions}
      />
      {linked}
    </Fill>
  );
}

export function PersonPage({
  tasks,
  userId,
  name,
  staged = false,
  away,
}: {
  tasks: TasksControl;
  userId: string;
  name?: string | undefined;
  staged?: boolean;
  away?: TaskHeadBack | undefined;
}): React.JSX.Element {
  return (
    <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
      <PersonColumn tasks={tasks} userId={userId} name={name} staged={staged} away={away} />
    </MemberDirectory>
  );
}
