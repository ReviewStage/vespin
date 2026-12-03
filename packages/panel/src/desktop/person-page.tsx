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
import {
  WORKSPACE_ROLE,
  type WorkspaceMachine,
  workspaceOfSlug,
} from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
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
import {
  queryOptions,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Duration } from "effect";
import { ListFilterIcon, MailIcon, UsersIcon } from "lucide-react";
import { memo, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { askAct } from "../act.js";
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
import { QUERY_ROOT } from "../query-keys.js";
import { centerWithin, scrollerOf } from "../scroll-within.js";
import { useInstantWorkspaceWrites } from "../settings/instant-writes.js";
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

/**
 * person-page.tsx -- one person's page in the listed workspace: who they are there, and what of theirs the window already holds.
 *
 * It stands in the plan's place as an agent's page does, opened from
 * wherever the window names a member, the reader among them, or someone
 * who left. Its head is their face at the page's size, their name, and
 * their role and email as the members read lists them, or that they left.
 * Under it stand the Managers they started, each the sidebar's Manager
 * row (`ManagerRow`), then their agents at work, the Inbox
 * items their agents wait on, the tasks assigned to them, the rest of the
 * tasks they created, and their other
 * agents, each from the listed workspace's task list and Inbox
 * (`@repo/features/person-page-model`), the workspace's automations they
 * made, and their machines, each by its platform's glyph wearing the Runs
 * on menu's dot for whether it is there now, its name, and its platform, a
 * section with nothing in it left out.
 * Until the members, the task list, the Inbox, and the automations are read,
 * placeholders stand where what each names will, and a read that failed
 * says that and offers Retry, so a page names nobody as someone outside the
 * workspace, and is called empty, only once its reads have answered.
 * Nothing on it is read for it but their machines
 * (`WORKSPACE_MACHINES_READ`), read as it opens and every half
 * minute while it stands, which say only what each machine is and whether
 * it is there, never its settings or whether agents may use it: it shows a
 * teammate only what the sidebar, the Inbox, an agent's card, and a
 * follower's card already show any member, never their personal workspace,
 * their answers, or another workspace's. A press on a
 * row opens what it names, and its ⋯, a right-click, and the menu key open
 * its acts: a task's the sidebar's, an agent's Copy link and Archive, an
 * Item's and an automation's Copy link, each link written under the
 * workspace the page stands in. A row arriving, leaving, or taken from a
 * section into another moves at once. Each section folds on a press on its head, its count read with
 * its noun, as a task's Overview's groups do.
 */

/** What a page's head says under a name, by who the person is to the workspace. */
function headLine(person: Actor): ReactNode {
  if (person.kind === ACTOR_KIND.PERSON) {
    const role = person.role === undefined ? undefined : ROLE_WORDS[person.role];

    // Note that their email is masked in a screen recording, and their role, one of the workspace's own, is not.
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

/** The name the page heads with: a member's own, never "You", since the badge says so. */
function headName(person: Actor): string {
  return person.kind === ACTOR_KIND.PERSON ? person.name : actorName(person);
}

/** A section: its name and count, then its rows, folding on a press on its head, open at first unless its owner holds its fold. */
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
  /** How it folds, where its owner holds it open or shut. */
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

/** What the section of what waits says where some of it could not be read. */
const ITEMS_NOT_READ = "Some inbox items could not be read.";

/** What an automation's row is, naming its ⋯ and menu "Automation actions". */
const AUTOMATION_THING = "Automation";

/** What the Automations section's count counts. */
const AUTOMATION_NOUN = { one: "automation", many: "automations" } as const satisfies Noun;

/**
 * One of their agents as a row, the row the task's own agents stand in at
 * the head of its description (`agent-list-row.tsx`), lining up with their
 * tasks' rows above, its menu the agent's own there too: a press opens its
 * tab, and its pull request's chip opens its Pull request tab on that task.
 */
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
  /** The agents control its menu acts through (`PersonAgentsSection`'s). */
  agents: AgentsControl;
  /** The pull request each listed agent opened, by agent. */
  pullRequests: ReadonlyMap<string, AgentPullRequest>;
  /** Whether it draws its ⋯, as its list does. */
  more: boolean;
  /** The selection it stands in, where it is one of several chosen. */
  chosen: ChosenRows | undefined;
  /** Where it stands in its section's run of rows (`VirtualTaskRows`). */
  place: VirtualRowPlace;
}): React.JSX.Element {
  const { task, agent: handed, at } = each;
  // Note that the row reads its own agent, since the page's are held still while a step of its turn moves nothing the page lays out (`useAgentsStartedBy`).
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

/**
 * Their agents as a section lists them, each the one handed last while its
 * agent, its time, and its task stand, and the list the one handed last
 * while it holds the same, so a change to their tasks alone, as a turn
 * ending re-sorts them, leaves the agents' sections as they were (`memo`).
 */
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

/** How wide the cells whose words differ row to row stand: an agent's row draws none of them. */
const AGENT_ROWS_FIT = {};

/**
 * A section of their agents: its name and count over its rows, drawing only those near the view of the page's scroller (`usePageScroll`),
 * every row while a find bar stands open (`VirtualTaskRows`' `overscan`),
 * chosen together as a task's related tasks are, a row chosen among several
 * offering Archive, or Unarchive, and Permanently delete on every one chosen
 * (`agents-selection.tsx`). Note that an agent is read again by its own id
 * before a teammate's is archived, because the agents control reads only
 * the open task's.
 */
const PersonAgentsSection = memo(function PersonAgentsSection({
  title,
  agents,
  count = agents.length,
  tasks,
  pullRequests,
}: {
  title: string;
  agents: readonly PersonAgent[];
  /** How many its head counts, those it lists and any the service counted past them (`personCounts`). */
  count?: number;
  tasks: TasksControl;
  /** The pull request each listed agent opened, by agent. */
  pullRequests: ReadonlyMap<string, AgentPullRequest>;
}): React.JSX.Element {
  const keys = useMemo(() => agents.map(({ agent }) => agent.id), [agents]);
  const { scroller, shiftedBy } = usePageScroll();
  // Note that the run draws every row while a find bar stands open over the page.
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

/** One of their Managers as a row, the sidebar's Manager row (`ManagerRow`), reading its own agent so a step of its turn draws it alone, its face wearing the working mark while it works. */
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
  /** The agents control its menu acts through (`useManagerAgents`). */
  agents: AgentsControl;
  /** Whether it draws its ⋯, as its list does. */
  more: boolean;
  /** The selection it stands in, where it is one of several chosen. */
  chosen: ChosenRows | undefined;
  /** Where it stands in its section's run of rows (`VirtualTaskRows`). */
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

/**
 * The section of their Managers, the workspace's agents on no task they
 * started, drawn as their agents' section is (`PersonAgentsSection`): its
 * name and count over its rows, chosen together, each a Manager's row
 * (`ManagerRow`). Every Manager of theirs is listed, since the list
 * carries the workspace's every one, so it counts what it lists.
 */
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

/** What the page's ⋯ is called, on its button and its menu alike. */
const PERSON = PERSON_PAGE_WORDS.PERSON;

/**
 * The workspace the page's links are written under: the one its page stands
 * in, by its address step `standing`, by its slug where it has one, else by
 * its id; none where it is not known, so nothing copies a link that names no
 * workspace.
 */
function linkWorkspaceOf(tasks: TasksControl, standing: string | undefined): string | undefined {
  const theirs = standing === undefined ? undefined : workspaceOfSlug(tasks.workspaces, standing);
  const home = theirs ?? tasks.workspace;

  return home?.slug ?? home?.id;
}

/**
 * The header's end: their tasks in the sidebar, where the workspace is
 * shared and so filters by who created a task; and ⋯, holding Copy link
 * and Copy email for a member in one group, then the workspace's members in
 * Settings for its owners and admins.
 */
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
  /** Whether the workspace is shared, which alone filters the sidebar by person. */
  shared: boolean;
  onShowTasks: () => void;
  /** Whether a phone heads the page, whose one ⋯ offers the sidebar's filter too, its button not drawn. */
  phone?: boolean;
}): React.JSX.Element {
  const openSettings = useOpenSettings();
  const standing = usePersonRoute().workspace;
  const copy = useCopyToast();
  // Note that a row's Copy link prints ⇧⌘C as the chord's link changes, so the row is drawn again as it does.
  useShortcutTargetsOf(APP_COMMAND.COPY_LINK);
  const menu = useMenu(tasks.shown);
  const member = person.kind === ACTOR_KIND.PERSON ? person : undefined;
  const you = member?.you === true;
  const { workspace } = tasks;

  // Only a member the members read lists has a row there to manage; someone who left has none.
  const manages =
    member?.role !== undefined &&
    workspace !== undefined &&
    (workspace.role === WORKSPACE_ROLE.OWNER || workspace.role === WORKSPACE_ROLE.ADMIN);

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
      {/* A phone's ⋯ always stands, since it also stands in for ⌘F (`phoneFindGroups`). */}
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

/** The workspace's automations a person made, as read: whether the list is still being read or could not be, and its Retry. */
interface PersonAutomations {
  readonly automations: readonly AutomationSummary[];
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
}

/**
 * The workspace's automations the person made: the workspace's alone,
 * never their personal ones, which only they read. None while the list is read or where
 * it could not be, which the page says rather than pass for a person with none.
 */
function usePersonAutomations(workspaceId: string | undefined, userId: string): PersonAutomations {
  const { read, reload } = useAutomations(workspaceId);

  // Note that their automations keep one identity while the read stands, so their rows draw again only as it changes.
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

/** One of their automations as a row: its clock wearing how its newest run went, its name, and what fires it, then a failure's mark and when it runs next, hanging its card; a press opens it, and its ⋯, right-click, long press and menu key offer Copy link, a finger's row drawing no ⋯. */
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

/**
 * Their automations as the Automations page draws them (`AutomationListRow`),
 * under Unified surfaces: its switch, its muting while off, and its whole ⋯,
 * its Manager named where it is aimed at one.
 */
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

/** Their automations' rows: the Automations page's own under Unified surfaces, else the page's own short row. */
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

/** What their machines are called, a section's title and the noun its count reads with. */
const MACHINES_TITLE = "Machines";

const MACHINE_NOUN = { one: "machine", many: "machines" } as const satisfies Noun;

/** How often their machines are read again while the page stands, since where each stands moves by the minute. */
const MACHINES_READ_EVERY = Duration.seconds(30);

/** Their machines as the page draws them, none while they are first read or where they never could be, and whether the latest read failed, which the page says rather than pass a stale or missing answer for a fresh one. */
interface PersonMachines {
  readonly machines: readonly WorkspaceMachine[];
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
}

/**
 * Their machines in the workspace the page stands in, read as it opens and
 * every half minute while it stands; none outside a workspace. Under Instant
 * surfaces the host holds them (`LIVE_READ.PERSON_MACHINES`) and keeps them
 * across a launch, so the page draws them at once while they are read
 * again, and says a failure only where they were never read.
 */
function usePersonMachines(workspaceId: string | undefined, userId: string): PersonMachines {
  const instant = useInstantWorkspaceWrites(workspaceId);

  const read = useQuery({
    queryKey: [QUERY_ROOT.MEMBER_MACHINES, workspaceId, userId],
    queryFn: () =>
      workspaceId === undefined
        ? Promise.reject(new Error("No workspace is listed."))
        : askAct(ACT_KIND.WORKSPACE_MACHINES_READ, { workspaceId, userId }),
    enabled: workspaceId !== undefined && !instant,
    refetchOnMount: "always",
    refetchInterval: Duration.toMillis(MACHINES_READ_EVERY),
    retry: false,
  });

  const held = useHeld(personMachinesQuery(instant ? workspaceId : undefined, userId));
  const { mutate: retryHeld } = useMutation(personMachinesRetryMutation());

  const none = { machines: [], reading: false, failed: false, onRetry: () => void read.refetch() };

  if (workspaceId === undefined) return none;

  if (instant) {
    const machines = heldValue(held);
    const onRetry = () => retryHeld({ workspaceId, userId });

    if (machines !== undefined) return { ...none, machines, onRetry };

    return held.standing === HELD_STANDING.NEVER_FAILED
      ? { ...none, failed: true, onRetry }
      : { ...none, reading: true, onRetry };
  }

  // Note that a poll that failed keeps its last answer drawn and still says it failed, so a stale dot never passes for a fresh one.
  if (read.data !== undefined) {
    return { ...none, machines: read.data.machines, failed: read.isError };
  }

  return read.isError ? { ...none, failed: true } : { ...none, reading: true };
}

/**
 * The Machines section's fold, open at first, which a machine the page is
 * opened at opens again, each time it is asked for, so its row is drawn to
 * land on.
 */
function useMachinesFold(landing: PersonLanding | undefined): GroupFold {
  const [open, setOpen] = useState(true);
  const ask = landing?.ask;

  useEffect(() => {
    if (ask !== undefined) setOpen(true);
  }, [ask]);

  return { open, onOpenChange: setOpen };
}

/** The id a machine's row wears, which a landing finds it by. */
function machineRowId(machineId: string): string {
  return `person-machine-${machineId}`;
}

/**
 * Takes the view to the machine the page was opened at and lights its row,
 * once each time it is asked for (`PersonLanding.ask`), as soon as the
 * machine is drawn; a machine they do not have, or no longer do, is given
 * up on quietly, the page standing as it opened. Note that it scrolls the
 * page's own scroller rather than call `scrollIntoView`, since the page may
 * still be sliding in.
 */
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

/**
 * One of their machines as a row: its platform's glyph wearing whether it
 * is there now, its name, and its platform in words. Note that its
 * standing is the dot's alone to the eye, with words for a reader only,
 * since the row's leading mark is decoration.
 */
function MachineRow({
  machine,
  name,
}: {
  machine: WorkspaceMachine;
  /** What the list calls it (`machineName`): This Mac on the reader's own page. */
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

/** Their machines' rows, each named as every list of machines names it, This Mac on the reader's own page, the one the page was opened at landed on. */
function MachineRows({
  machines,
  thisMac,
  landing,
}: {
  machines: readonly WorkspaceMachine[];
  /** The reader's own Mac, which only their own page names so. */
  thisMac: ThisMac;
  /** The machine the page was opened at, none where it was opened at none. */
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

/** The page's title: their face beside their name, which is the page's one `h1`. */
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

/** The line under the title: You where it is the reader, and who they are here. */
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

/** What waits on them in the Inbox, its rows the Inbox's own; drawn again only as its items or its words move (`memo`). */
const PersonWaiting = memo(function PersonWaiting({
  title,
  listed,
  tasks,
  you,
}: {
  title: string;
  listed: WaitingItems["items"];
  tasks: TasksControl;
  /** Whether it is the reader's own page, whose items wait on them. */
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

/**
 * One section of a person's tasks, the first `PERSON_TASKS_SHOWN` of them,
 * newest first, wearing no face, since the page's head says whose they
 * are; and under it, where it leaves some out and the sidebar filters by
 * person, the foot that says how many more there are and lists every one
 * in the sidebar (`onShowAll`), folding away with the rows.
 */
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
  /** How many its head counts, those it lists and any the service counted past them (`personCounts`). */
  count: number;
  tasks: TasksControl;
  /** Whether a task is unread, as the sidebar's rows count it. */
  unread: (task: TaskSummary) => boolean;
  /** Lists every one in the sidebar, which filters by assignee alone, so a section of what they created offers none. */
  onShowAll?: (() => void) | undefined;
}): React.JSX.Element | null {
  if (listed.length === 0) return null;

  // Note that the foot stands in the section, close under the rows, so a fold puts it away with them.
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

/** A section's first `PERSON_TASKS_SHOWN` tasks. */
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
        // Note that a teammate's tasks are looked at rather than gone back to, so each opens on its plan.
        onOpen={tasks.onSelect}
        face={false}
      />
    </ReplayMask>
  );
}

/**
 * A person's tasks and agents read from the service (`TASKS_PERSON_PAGE`),
 * which reads their newest into the task list and answers how many of each
 * it counted, beside how many of them the list held as it asked: keyed by
 * those, so a change to what the list holds of theirs asks again, and the
 * last answer for the same person stands meanwhile. One the service did not
 * answer counts nothing past what the list holds, and none is asked until
 * the list has been read, since the host answers none before, nor where
 * the host holds the page instead (`asks`).
 */
function personPageQueryOptions(
  workspaceId: string | undefined,
  personId: string,
  held: PersonCounts,
  asks: boolean,
) {
  return queryOptions({
    queryKey: [
      QUERY_ROOT.PERSON_PAGE,
      workspaceId,
      personId,
      held.assigned,
      held.created,
      held.agents,
    ],
    queryFn:
      workspaceId === undefined || !asks
        ? skipToken
        : async (): Promise<PersonCounted | null> => {
            const answer = await askAct(ACT_KIND.TASKS_PERSON_PAGE, { workspaceId, personId });

            return "failure" in answer ? null : { counts: answer.counts, held };
          },
    // Note that only the same person's last answer stands while theirs is asked again, never another's.
    placeholderData: (last, lastQuery) =>
      lastQuery !== undefined &&
      lastQuery.queryKey[1] === workspaceId &&
      lastQuery.queryKey[2] === personId
        ? last
        : undefined,
    retry: false,
  });
}

/** Whether two of a page's counts are the same. */
function sameCounts(one: PersonCounts, other: PersonCounts): boolean {
  return (
    one.assigned === other.assigned && one.created === other.created && one.agents === other.agents
  );
}

/**
 * Asks the page the host holds again each time what the list holds of the
 * person moves, as a task of theirs reassigned or one they started, so its
 * counts never stand on what the list held before, as the page's own read
 * is asked again by what it holds (`personPageQueryOptions`); nothing as it
 * first opens, which the host's hold already asks, nor outside a workspace.
 */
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

/**
 * The counts of a page the host holds, beside what the list holds now: so
 * each section counts as many as the service did, or as the list holds
 * where that is more, since the tasks it answered are laid into the list as
 * it answers; none while it holds none.
 */
function heldCounted(
  page: AppPersonPage | undefined,
  held: PersonCounts,
): PersonCounted | undefined {
  return page === undefined ? undefined : { counts: page.counts, held };
}

/** What a phone's bar over the page is named by. */
const PERSON_PHONE_PLACE = "person-page";

/** The page inside the workspace's member directory, which names the person. */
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
  // What a phone's bar picks up from the page's header once it scrolls away.
  const [pickUp, setPickUp] = useState<ToolbarPickUp>({ name: "", shown: false });
  // Note that only their agents are read, and those only for what lays the page out, so a step of anyone's turn draws no page (`useAgentsStartedBy`).
  const liveAgents = useAgentsStartedBy(tasks.agentsCarried, { userId });
  const theirTaskIds = useMemo(() => agentTaskIds(liveAgents), [liveAgents]);

  // The listed workspace's tasks, or every task while none is listed, that are theirs or their agents', as the sidebar lists them.
  const listed = useTasksAbout(tasks.typedNames, tasks.workspace?.id, {
    userId,
    taskIds: theirTaskIds,
  });

  // Under Instant surfaces the host holds their page's counts, kept across a launch, and lays its newest tasks into the list as it reads them.
  const instant = useInstantWorkspaceWrites(tasks.workspace?.id);
  const heldPage = useHeld(personPageQuery(instant ? tasks.workspace?.id : undefined, userId));

  // Named as the list names them, else as the members read does, else by the name the page was opened with, else as the former members read does; nobody's name where none does.
  const { members, readerId, former, refused, retry } = useMemberDirectory();
  const member = members?.find((each) => each.userId === userId);
  const known = opened === undefined ? undefined : { userId, name: opened };
  // Note that someone who left having only revised or answered is named by the former members read alone, since a link to them opens with no name.
  const left = former?.find((each) => each.userId === userId);
  const listedPullRequests = useListedAgentPullRequests(tasks.agentsCarried);
  const ref = personRef(userId, listed, liveAgents) ?? member ?? known ?? left;
  const person = personActor(ref, members, readerId, former);
  // The sidebar's own view, so their tasks are listed there as its Assigned to lists them, whoever created them.
  const taskView = useTaskListView(tasks.workspace?.id, staged);
  const memberCount = tasks.workspace?.memberCount;
  const shared = memberCount === undefined ? (members?.length ?? 0) > 1 : memberCount > 1;

  const showTasks = useSteadyDoor(() =>
    taskView.onAssignedTo(
      userId === tasks.me ? { kind: ASSIGNED_TO.ME } : { kind: ASSIGNED_TO.MEMBER, userId },
    ),
  );

  // Note that the page keeps one identity while the list stands, so its lists draw again only as it changes.
  const workspaceId = tasks.workspace?.id;

  const page = useMemo(
    () => personPage(userId, listed, liveAgents, workspaceId),
    [userId, listed, liveAgents, workspaceId],
  );

  // Note that each section is handed its list as it was while its items stand, so a turn ending, which re-sorts their tasks, draws only the rows it moves.
  const working = useHeldAgents(page.working);
  const theirAgents = useHeldAgents(page.agents);
  const managers = useSteadyList(page.managers);
  const assigned = useSteadyList(page.assigned);
  const created = useSteadyList(page.created);
  // Each section counts what the list holds and what the service counted past it.
  const held = personHeld(page);

  const counted = useQuery(
    personPageQueryOptions(workspaceId, userId, held, tasks.listRead && !instant),
  );

  const counts = personCounts(
    page,
    instant ? heldCounted(heldValue(heldPage), held) : (counted.data ?? undefined),
  );

  usePersonPageAskedAgain(instant ? workspaceId : undefined, userId, held);

  // The pull request each agent the list follows opened, as a task's agents' rows chip it.
  const pullRequests = useMemo(
    () => new Map((listedPullRequests ?? []).map((each) => [each.agentId, each.pullRequest])),
    [listedPullRequests],
  );

  // A task's row is unread as its sidebar row is, so its weight and its menu's Mark as read agree with the sidebar's.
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

  // An item is theirs where it waits on them (`inboxWaitsOn`), on a task its assignee or else its agent's starter, by the list followed live from a service that names neither.
  // On the reader's own page it must also wait on them now as the sidebar's Inbox row counts it (`waitsOnReaderNow`), so one with a reminder still ahead is left out until it comes due.
  const waiting = useSteadyList(
    read.items.filter(
      ({ item }) =>
        (inboxWaitsOn(item)?.userId ?? agentStarter(liveAgents, item.agentId)) === userId &&
        (!you || waitsOnReaderNow(item, tasks.me, now)),
    ),
  );

  // Nobody the workspace's members or those who left name, as a link to someone outside it opens, is not found here; until both are read, nobody is.
  const unnamed = person.kind === ACTOR_KIND.SOMEONE && person.reason === SOMEONE_REASON.UNNAMED;

  if (unnamed && members !== undefined && former !== undefined) {
    // A phone's page still leads with its way back, the drawer and the places bar out of reach.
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

  // Note that someone nothing names yet is drawn as a placeholder, because only settled reads may say they are not in the workspace.
  const theirs = you ? "your" : "their";

  // A refused read will not name them, so the page says so and offers Retry rather than wait.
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
        // A phone's page offers its acts from its bar's one ⋯ instead.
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
          {/* Note that the Inbox's placeholder, or its failure, stands where its section will, right after Working now. */}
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
          {/* Note that the page is said to be empty only once it names someone and the task list, the Inbox, the automations, and the machines have answered, since any may yet name something, or nobody may be found. */}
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

  // Every link on the page, a row's Copy link among them, is written under the workspace it stands in.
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

/** A person's page, in the plan's place, read against the listed workspace's members. */
export function PersonPage({
  tasks,
  userId,
  name,
  staged = false,
  away,
}: {
  tasks: TasksControl;
  userId: string;
  /** The name the place that opened the page knew them by: someone who left, whom only an edit names. */
  name?: string | undefined;
  /** Whether the run is a fixture's, whose sidebar view is kept nowhere. */
  staged?: boolean;
  /** A phone's way back out of the page, the window's Back, which heads it as a phone's page; none elsewhere. */
  away?: TaskHeadBack | undefined;
}): React.JSX.Element {
  return (
    <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
      <PersonColumn tasks={tasks} userId={userId} name={name} staged={staged} away={away} />
    </MemberDirectory>
  );
}
