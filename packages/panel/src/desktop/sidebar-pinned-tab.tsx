import { AGENT_BOUNDS, type AgentSummary, type ListedAgent } from "@repo/features/agent-wire";
import { type NumberedAddress, pullRequestAddressOf } from "@repo/features/link-grammar";
import type { CatalogModel } from "@repo/features/models-wire";
import type { TaskPullRequestLine, TaskSummary } from "@repo/features/task-wire";
import {
  BUTTON_SIZE,
  HOVER_CARD_ROW_LOOK,
  HoverCard,
  HoverCardHead,
  HoverCardList,
  HoverCardNote,
  HoverCardRow,
  HoverCardRule,
  IconButton,
  InlineEdit,
  LIST_DENSITY,
  LIST_ROW_ACTIONS,
  LIST_ROW_CURRENT,
  LIST_ROW_INK,
  ListRow,
  type ListRowNest,
  RowHint,
  RowHintOptions,
  Tooltip,
  VisuallyHidden,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import {
  pullRequestLabelOf,
  STRIP_TAB_KIND,
  samePullRequestAddress,
} from "@repo/ui/tab-strip-model";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { absurd, Predicate } from "effect";
import { useCallback, useMemo, useRef } from "react";
import { useCoarsePointer } from "../coarse-pointer.js";
import { commandAction, commandHead, PANEL_COMMAND } from "../command-items.js";
import { agentPlace, useLinkItems, useOpenInTab } from "../copy-link-item.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { agentName, RENAME_FAILED } from "../tasks/agent-model.js";
import { agentSubject, NOTHING_HELD } from "../tasks/agent-ref.js";
import { useChangesPeople } from "../tasks/changes-people.js";
import { peopleOf } from "../tasks/pull-request-card.js";
import { stripTabLook } from "../tasks/strip-tab-kinds.js";
import { PlanGlyph, TAB_KIND, type TabSubject, tabLook } from "../tasks/tab-look.js";
import { openRepositoryOnGitHub } from "../tasks/task-repository-menus.js";
import { useListedPullRequest } from "../tasks/use-agent-pull-request.js";
import {
  type AgentsControl,
  type HeldPeople,
  placeAgents,
  useTaskAgents,
} from "../tasks/use-agents.js";
import { isAgentPin, type SidebarPin } from "../tasks/use-side-panel.js";
import { useTaskPullRequests } from "../tasks/use-task-work.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useRefocusAfterEdit } from "../use-refocus-after-edit.js";
import { type MenuAction, type MenuEntry, rowMenu } from "./action-menu.js";
import { agentMenuGroups, rowDoors, useAgentActions } from "./agent-actions.js";
import { useRowPlace, withRowMoves } from "./row-moves.js";
import { listedAgentOf } from "./side-panel.js";
import { tabCard } from "./tab-card.js";
import { PullRequestLine, RepositoryDetail } from "./task-card.js";

const UNPIN = commandHead(PANEL_COMMAND.UNPIN_TAB);

const GONE_NOTE = "No longer on this task";

export interface PinnedOn {
  readonly task: TaskSummary;
}

function pinTaskId(pin: SidebarPin): string {
  return pin.task;
}

function pinGone(pin: SidebarPin, tasks: TasksControl, control: AgentsControl): boolean {
  if (pinTaskId(pin) !== tasks.activeTaskId) return false;
  const agentId = pinAgentId(pin);

  if (agentId === undefined) return false;
  const { agents } = control;

  return agents !== undefined && !agents.some((agent) => agent.id === agentId);
}

function pinSubject(
  pin: SidebarPin,
  on: PinnedOn,
  agent: AgentSummary | undefined,
  pullRequest: PinnedPullRequest | undefined,
): TabSubject {
  const plan = { name: on.task.name, status: on.task.status };
  const standing = agent ?? (isAgentPin(pin) ? { model: pin.model } : undefined);

  return stripTabLook(pin.tab, { plan, pullRequest, agent: { name: pin.label, agent: standing } });
}

type PinnedPullRequest = TaskPullRequestLine;

function pinnedAddress({ tab }: SidebarPin): NumberedAddress | undefined {
  return Predicate.isString(tab) || tab.kind !== STRIP_TAB_KIND.CHANGES ? undefined : tab.changes;
}

function openListedOf(
  pin: SidebarPin,
  tasks: TasksControl,
  agents: AgentsControl,
): ReturnType<typeof listedAgentOf> {
  const address = pinnedAddress(pin);

  if (address === undefined || pinTaskId(pin) !== tasks.activeTaskId) return undefined;

  return listedAgentOf(agents, address);
}

function pinPullRequest(
  pin: SidebarPin,
  onTask: readonly TaskPullRequestLine[],
): PinnedPullRequest | undefined {
  const address = pinnedAddress(pin);

  if (address === undefined) return undefined;

  return onTask.find((line) => {
    const named = line.url === undefined ? undefined : pullRequestAddressOf(line.url);

    return named !== undefined && samePullRequestAddress(named, address);
  });
}

function namedPin<Pin extends SidebarPin>(
  pin: Pin,
  agent: AgentSummary | undefined,
  pullRequest: PinnedPullRequest | undefined,
  models: readonly CatalogModel[] | undefined,
): Pin {
  if (agent !== undefined) return { ...pin, label: agentName(agent, models) };

  return pullRequest === undefined ? pin : { ...pin, label: pullRequestLabelOf(pullRequest) };
}

function pinAgentId({ tab }: SidebarPin): string | undefined {
  if (Predicate.isString(tab)) return undefined;

  switch (tab.kind) {
    case STRIP_TAB_KIND.AGENT:
      return tab.agent;
    case STRIP_TAB_KIND.CHANGES:
    case STRIP_TAB_KIND.FILE:
      return undefined;
    default:
      return absurd(tab);
  }
}

function unpinItem(onUnpin: () => void): MenuAction {
  return commandAction(PANEL_COMMAND.UNPIN_TAB, onUnpin, undefined);
}

function openAgentOf(
  pin: SidebarPin,
  tasks: TasksControl,
  agents: AgentsControl,
): AgentSummary | undefined {
  if (!isAgentPin(pin) || pin.task !== tasks.activeTaskId) return undefined;

  return agents.agents?.find((each) => each.id === pin.tab.agent);
}

function pinAgent(
  pin: SidebarPin,
  on: PinnedOn,
  tasks: TasksControl,
  agents: AgentsControl,
  listed: ListedAgent | undefined,
): AgentSummary | undefined {
  if (!isAgentPin(pin)) return undefined;
  const open = pin.task === tasks.activeTaskId ? agents.agents : undefined;

  if (open !== undefined) return open.find((agent) => agent.id === pin.tab.agent);

  return listed?.taskId === on.task.id && listed.archivedAt === undefined ? listed : undefined;
}

function PinPullRequest({ agentId }: { agentId: string }): React.JSX.Element | null {
  const pullRequest = useListedPullRequest(agentId);

  return pullRequest === undefined ? null : (
    <>
      <HoverCardRule />
      <HoverCardList label="Pull request">
        <PullRequestLine pullRequest={pullRequest} />
      </HoverCardList>
    </>
  );
}

function pinChangesCard(
  pin: SidebarPin,
  tasks: TasksControl,
  agents: AgentsControl,
  gone: boolean,
  people: HeldPeople | undefined,
  onOpenAgent: (agentId: string) => void,
): React.JSX.Element | null {
  const listed = openListedOf(pin, tasks, agents);

  if (gone || listed === undefined) return null;
  const { agent, pullRequest } = listed;

  return tabCard({
    kind: TAB_KIND.CHANGES,
    subject: agentSubject(agents, agent.id, NOTHING_HELD, false),
    models: agents.models,
    pullRequest,
    people: peopleOf(people, pullRequest),
    onOpenAgent: () => onOpenAgent(agent.id),
  });
}

function pinnedOnLook(on: PinnedOn) {
  return { glyph: <PlanGlyph status={on.task.status} />, label: on.task.name };
}

function PinnedTabCard({
  pin,
  on,
  agent,
  pullRequest,
  gone,
  onOpenHolder,
}: {
  pin: SidebarPin;
  on: PinnedOn;
  agent: AgentSummary | undefined;
  pullRequest: PinnedPullRequest | undefined;
  gone: boolean;
  onOpenHolder: () => void;
}): React.JSX.Element {
  const agentId = pinAgentId(pin);
  const repository = on.task.repository;
  const pictures = useRepositoryPictures();
  const holder = pinnedOnLook(on);

  return (
    <HoverCard data-pinned-tab-card="">
      <HoverCardHead
        glyph={tabLook(pinSubject(pin, on, agent, pullRequest)).icon}
        name={pin.label}
      />
      <HoverCardRow
        look={HOVER_CARD_ROW_LOOK.DETAIL}
        glyph={holder.glyph}
        label={holder.label}
        onPress={onOpenHolder}
      />
      {repository === null ? null : (
        <RepositoryDetail
          repository={repository}
          pictures={pictures}
          onOpenGitHub={openRepositoryOnGitHub}
        />
      )}
      {gone ? <HoverCardNote>{GONE_NOTE}</HoverCardNote> : null}
      {agentId !== undefined ? (
        <PinPullRequest agentId={agentId} />
      ) : pullRequest === undefined ? null : (
        <>
          <HoverCardRule />
          <HoverCardList label="Pull request">
            <PullRequestLine pullRequest={pullRequest} />
          </HoverCardList>
        </>
      )}
    </HoverCard>
  );
}

interface PinnedRowDrawn {
  pin: SidebarPin;
  nest: ListRowNest | undefined;
  place: VirtualRowPlace | undefined;
  card: React.ReactNode;
  glyph: React.JSX.Element;
  gone: boolean;
  current: boolean;
  inSight: boolean;
  tasks: TasksControl;
  onOpen: () => void;
  onUnpin: () => void;
}

function PinnedTabRow({
  drawn,
  groups,
  editor,
  description,
  rowRef,
  openInTab,
}: {
  drawn: PinnedRowDrawn;
  groups: readonly (readonly MenuEntry[])[];
  openInTab?: (() => void) | undefined;
  editor?: React.ReactNode;
  description?: React.ReactNode;
  rowRef?: ((press: HTMLElement | null) => void) | undefined;
}): React.JSX.Element {
  const { pin, nest, place, card, glyph, gone, current, inSight, tasks, onOpen, onUnpin } = drawn;
  const rowPlace = useRowPlace();
  const coarse = useCoarsePointer();
  const editing = editor !== undefined;

  return (
    <RowHintOptions card={card}>
      <ListRow
        ref={rowRef}
        nest={nest}
        place={place}
        density={LIST_DENSITY.DENSE}
        ink={LIST_ROW_INK.SIDEBAR}
        leading={
          <span className="sidebar-pinned-tab-glyph flex [&_.state-glyph]:[--state-glyph-size:var(--spacing-ui-16)] [&_svg]:size-ui-16">
            <ReplayMask>{glyph}</ReplayMask>
          </span>
        }
        title={
          editing ? (
            editor
          ) : gone ? (
            <span className="sidebar-pinned-tab-gone opacity-55">
              <ReplayMask>{pin.label}</ReplayMask>
              <VisuallyHidden>(unavailable)</VisuallyHidden>
            </span>
          ) : (
            <ReplayMask>{pin.label}</ReplayMask>
          )
        }
        description={description}
        current={current ? LIST_ROW_CURRENT.PAGE : undefined}
        hint={editing ? undefined : { Hint: RowHint, label: pin.label }}
        onPress={
          editing
            ? undefined
            : () => {
                if (!gone) onOpen();
              }
        }
        onOpenInTab={editing || gone ? undefined : openInTab}
        menu={
          editing
            ? undefined
            : rowMenu("Pinned tab", withRowMoves(groups, rowPlace), tasks.shown && inSight, true)
        }
        more={!coarse}
        actionsAt={LIST_ROW_ACTIONS.HOVER}
        actions={
          editing || coarse ? null : (
            <Tooltip label={UNPIN.label}>
              <IconButton
                icon={UNPIN.icon}
                label={`${UNPIN.label} ${pin.label}`}
                size={BUTTON_SIZE.COMPACT}
                onClick={onUnpin}
              />
            </Tooltip>
          )
        }
      />
    </RowHintOptions>
  );
}

function PinnedAgentRow({
  agent,
  agents,
  drawn,
}: {
  agent: AgentSummary;
  agents: AgentsControl;
  drawn: PinnedRowDrawn;
}): React.JSX.Element {
  const { pin, tasks, onUnpin } = drawn;
  const row = useRef<HTMLElement | null>(null);

  const hold = useCallback((press: HTMLElement | null) => {
    row.current = press;
  }, []);

  const actions = useAgentActions(agent, agents, {
    label: pin.label,
    shown: tasks.shown,
    terminals: { onOpenTerminal: undefined },
  });

  const { rename } = actions;
  const editing = rename?.editing === true;
  const endedByKey = useRefocusAfterEdit(editing, row);

  const groups = [
    [unpinItem(onUnpin)],
    ...agentMenuGroups({ ...rowDoors(actions.doors), onCopy: actions.doors.onCopy }),
  ];

  return (
    <>
      <PinnedTabRow
        drawn={drawn}
        groups={groups}
        rowRef={hold}
        openInTab={actions.openInTab}
        editor={
          editing ? (
            <InlineEdit
              value={rename.asked ?? pin.label}
              label="Agent name"
              maxLength={AGENT_BOUNDS.MAX_TITLE_CHARS}
              editing
              onEnd={(edit) => {
                endedByKey(edit.byKey);
                rename.end(edit.value);
              }}
            />
          ) : undefined
        }
        description={rename?.refused === true ? <span>{RENAME_FAILED}</span> : undefined}
      />
      {actions.dialog}
    </>
  );
}

export function SidebarPinnedTab({
  tasks,
  pin: kept,
  on,
  nest,
  place,
  current,
  inSight,
  onOpen,
  onOpenHolder,
  onUnpin,
}: {
  tasks: TasksControl;
  pin: SidebarPin;
  current: boolean;
  on: PinnedOn;
  nest?: ListRowNest | undefined;
  place?: VirtualRowPlace | undefined;
  inSight: boolean;
  onOpen: () => void;
  onOpenHolder: () => void;
  onUnpin: () => void;
}): React.JSX.Element {
  const livePullRequest = pinPullRequest(kept, useTaskPullRequests(on.task.id));
  const pinnedAgentId = isAgentPin(kept) && tasks.agentsCarried ? kept.tab.agent : undefined;
  const listedAgent = useTaskListRow(useTaskListCollections().agents, pinnedAgentId);

  const ofOpenAgents =
    pinTaskId(kept) === tasks.activeTaskId &&
    (pinAgentId(kept) !== undefined || pinnedAddress(kept) !== undefined);

  const idleAgents = useMemo(() => placeAgents(tasks.agents), [tasks.agents]);
  const agents = useTaskAgents(ofOpenAgents ? tasks.agents : idleAgents);
  const agent = pinAgent(kept, on, tasks, agents, listedAgent);
  const pin = namedPin(kept, agent, livePullRequest, tasks.agents.models);
  const gone = pinGone(pin, tasks, agents);
  const taskId = pinTaskId(pin);

  const changesPeople = useChangesPeople(pinnedAddress(pin));

  const changesCard = pinChangesCard(pin, tasks, agents, gone, changesPeople, (agentId) => {
    if (taskId !== undefined) tasks.onShowAgent(taskId, agentId);
  });

  const linkItemsOf = useLinkItems();
  const inTabOf = useOpenInTab();

  const drawn: PinnedRowDrawn = {
    pin,
    nest,
    place,
    card:
      changesCard !== null ? (
        changesCard
      ) : (
        <PinnedTabCard
          pin={pin}
          on={on}
          agent={agent}
          pullRequest={livePullRequest}
          gone={gone}
          onOpenHolder={onOpenHolder}
        />
      ),
    glyph: tabLook(pinSubject(pin, on, agent, livePullRequest)).icon,
    gone,
    current,
    inSight,
    tasks,
    onOpen,
    onUnpin,
  };

  const open = openAgentOf(pin, tasks, agents);

  if (open !== undefined) return <PinnedAgentRow agent={open} agents={agents} drawn={drawn} />;
  const linked = isAgentPin(pin) ? agentPlace(pin.tab.agent) : undefined;
  const links = linked === undefined ? [] : linkItemsOf(linked);

  return (
    <PinnedTabRow
      drawn={drawn}
      groups={[[unpinItem(onUnpin)], ...(links.length === 0 ? [] : [links])]}
      openInTab={linked === undefined ? undefined : inTabOf(linked)}
    />
  );
}
