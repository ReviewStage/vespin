import {
  AGENT_BOUNDS,
  type AgentPullRequest,
  type AgentSummary,
  type ListedAgent,
} from "@repo/features/agent-wire";
import { openerOf } from "@repo/features/link-standing-model";
import { machineAsksByAgent } from "@repo/features/machine-ask-live";
import {
  STARTED_STANDING,
  type StartedAgentsStanding,
  startedHeard,
  startedShown,
} from "@repo/features/task-agents-model";
import { isManager, managerChatUnread } from "@repo/features/workspace-managers-model";
import { selectAgentPinned } from "@repo/host/app-state-reads";
import {
  BUTTON_SIZE,
  InlineEdit,
  type InlineEditHandle,
  LIST_DENSITY,
  LIST_ROW_CURRENT,
  LIST_ROW_INK,
  ListRow,
  type ListRowFold,
  type ListRowNest,
  OneLine,
  RowHint,
  RowHintOptions,
  TASK_ROW_CELL,
  TaskRow,
  type TaskRowCell,
  TaskRowGlyph,
  Time,
  WorkingCount,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, type RefObject, useCallback, useMemo, useRef, useState } from "react";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { useMachineAsks } from "../machine-asks.js";
import { failedUnderMark } from "../state-glyph.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { RENAME_FAILED } from "../tasks/agent-model.js";
import type { AgentSubject } from "../tasks/agent-ref.js";
import { changesAddressOf, useChangesPeople } from "../tasks/changes-people.js";
import { useChatMarkedUnread } from "../tasks/manager-chat-looks.js";
import { PullRequestCard, peopleOf } from "../tasks/pull-request-card.js";
import { PullRequestChip } from "../tasks/pull-request-chip.js";
import { RunsOnPlace } from "../tasks/runs-on.js";
import { AgentGlyph, agentEndMark } from "../tasks/tab-look.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { useAgentPinWrite } from "../tasks/use-pin-writes.js";
import { useUnreadTasks } from "../tasks/use-task-looks.js";
import { appStateQuery, selectFixtureStaged, selectSignedIn } from "../use-app-state.js";
import { useRefocusAfterEdit } from "../use-refocus-after-edit.js";
import { type MenuEntry, rowMenu } from "./action-menu.js";
import { agentRowMenuGroups, FACE_IN, rowDoors, useAgentActions } from "./agent-actions.js";
import { RecentManagerFaceWell } from "./manager-face-recent.js";
import { useRowPlace, withRowMoves } from "./row-moves.js";
import { moveToSectionEntry, type SectionDialogs, useSectionDialogs } from "./sidebar-sections.js";
import { useFocusedRowKeys } from "./task-actions.js";
import { SIDEBAR_ROW_TIME } from "./task-card.js";
import { WaitingCount } from "./task-row-parts.js";
import { type ChosenRows, chosenRowMenu } from "./tasks-selection.js";

/**
 * agent-list-row.tsx -- one agent as every list of agents draws it, at the head of a task's description and on a person's page alike, in a task's row's anatomy, offering the agent's one menu, so the lists never drift.
 *
 * The row is a `TaskRow` in a list of its own (`TaskRows`, or
 * `VirtualTaskRows` where it draws only the rows near the view), its cells
 * `AGENT_ROW_CELLS`, so an agent's glyph stands in the status column at a
 * status chip's size (`TaskRowGlyph`), its name where a task's name stands,
 * and its time where a task's time stands, lining up with the task rows
 * beside it. Its glyph is its tab's (`AgentGlyph`), or for a Manager its
 * face (`ManagerGlyph`), which wears the working mark itself; the tab's glyph gives way to the
 * working mark while the agent works, and its name is masked in a screen
 * recording; its task is its card's to name. Its trailing run holds, in
 * turn: how many of its threads wait on the developer, as the sidebar's Inbox row counts them (`WaitingCount`);
 * how many of the agents it started, at every depth, still work, led by
 * the working mark (`WorkingCount`), where its list nests the agents it
 * started under it (`depth`, `nest`, `fold`) as a task's sub-tasks nest,
 * and nothing once none does; it counts no share done, as a task counts
 * its sub-tasks, since an agent at rest may work again; its
 * pull request, where it opened one, as a chip of GitHub's mark in GitHub's
 * color for where it stands and its number (`pull-request-chip.tsx`),
 * hanging the pull request's one card, the agent whose it is and who it
 * names among what the card says (`pull-request-card.tsx`); and where it
 * runs (`runs-on.tsx`), Cloud or the device, unless its list leaves that out
 * (`runsOn`), as the sidebar's Managers do, with its failed mark once its
 * turn failed, or once an agent it started failed, its hint saying how
 * many, so a fold never hides a failure. Its time says when it last moved, and its ⋯ comes in over
 * it, as a task's does.
 *
 * A press opens the agent, and its ⋯, a right-click, a long press, and the
 * menu key offer the agent's one menu over the doors a row has
 * (`agent-actions.tsx`) in the order a task's row keeps (`agentRowMenuGroups`),
 * its moves before Permanently delete where its list reorders it, as Pinned
 * does (`row-moves.tsx`): Copy link and Open in new tab; Rename, which turns
 * the row's name into its field until the edit ends, and for a Manager
 * Change face, which opens the same field with the face's picker open beside
 * it, and Settings…; Archive, asking first while a teammate's agent still
 * works, where a task's Status stands; Pin, or Unpin once the reader pinned
 * it, which stands it under the sidebar's Pinned (an archived agent's row
 * offers neither), and Move to, its sections; and last,
 * Permanently delete, asked first. A rename refused is
 * said under the name. A finger's row draws no ⋯ (`more`), its menu a long
 * press away. Its list chooses its rows together as a task list does, by
 * the box in a row's gutter, ⌘-click, ⇧-click, and ⌘A, and a row chosen
 * among several offers its list's acts on every one chosen instead, under
 * how many (`agents-selection.tsx`). An archived agent's row stands settled,
 * its name in the muted ink, as a done task's does, and its menu offers
 * Unarchive in Archive's place. A Manager's row stands unread, its name in
 * the heavier weight, while its chat said something after the reader's
 * mark of it (`managerChatUnread`), but on the Manager's own page standing open,
 * whose chat the reader sees as it lands, unless they marked it unread
 * there (`useChatMarkedUnread`), and in a staged run.
 *
 * In the sidebar (`AGENT_ROW_LOOK.SIDEBAR`), as its Managers and Pinned
 * draw it, the row is a sidebar task's row instead (`ListRow`, dense, in
 * the sidebar's ink): its glyph where a task's status glyph stands, its name
 * in the body's type, and its trailing run and time at its end as a task's
 * marks and time stand, so it lines up with the rows under it. Its menu,
 * rename, and current mark are the same either way; an agent on a task
 * there reads unread by its task's read mark, which is what keeps it in the
 * sidebar, and its pull request's chip presses for itself, beside the row's
 * press (`metaPresses`).
 *
 * A Manager's row being renamed draws its face as a well in the glyph's
 * place (`ManagerFaceWell`), as a section's head being named draws its icon,
 * its picker open where Change face opened the edit. The focus going into
 * the well or its picker ends nothing; a pick is saved at once and hands the
 * focus back to the name's field, so Return, Escape, or a press away ends
 * the edit, and a press away from the picker ends it too.
 */

/** How an agent's row is drawn: in a task list's columns (`TaskRow`), or as a sidebar task's row (`ListRow`), as the sidebar draws its Managers. */
export const AGENT_ROW_LOOK = {
  LIST: "list",
  SIDEBAR: "sidebar",
} as const;

export type AgentRowLook = (typeof AGENT_ROW_LOOK)[keyof typeof AGENT_ROW_LOOK];

/** The cells an agent's row draws, in a task's row's order. */
export const AGENT_ROW_CELLS = [
  TASK_ROW_CELL.STATUS,
  TASK_ROW_CELL.REPOSITORY,
  TASK_ROW_CELL.WAITING,
  TASK_ROW_CELL.SUB_TASKS,
  TASK_ROW_CELL.PULL_REQUESTS,
  TASK_ROW_CELL.AGENTS,
  TASK_ROW_CELL.UPDATED,
] as const satisfies readonly TaskRowCell[];

/** What an agent's row is, naming its ⋯ and menu "Agent actions". */
const AGENT_THING = "Agent";

/** Pin or Unpin, whichever the agent is not yet, for an unarchived agent; none for an archived one, whose pin stands nowhere. */
function pinEntries(
  agent: AgentSummary,
  pinned: boolean,
  onPin: (agentId: string, pinned: boolean) => void,
  subject: Parameters<typeof commandAction>[2],
): MenuEntry[] {
  if (agent.archivedAt !== undefined) return [];
  const command = pinned ? PANEL_COMMAND.UNPIN_AGENT : PANEL_COMMAND.PIN_AGENT;

  return [commandAction(command, () => onPin(agent.id, !pinned), subject)];
}

/** An agent's Move to section, where its workspace is known; none for an archived one, which no section keeps, or a pinned one, which stands under Pinned alone until unpinned. */
function sectionEntry(
  agent: AgentSummary & Partial<Pick<ListedAgent, "workspaceId">>,
  pinned: boolean,
  sections: { readonly dialogs: SectionDialogs; readonly name: string },
): MenuEntry | undefined {
  const { workspaceId } = agent;

  if (workspaceId === undefined || agent.archivedAt !== undefined || pinned) return undefined;

  return moveToSectionEntry({ agentId: agent.id }, workspaceId, sections.dialogs, sections.name);
}

/** One agent's row; see the module's head. */
export function AgentListRow({
  agent,
  agents,
  shown,
  subject,
  at,
  card,
  pullRequest,
  waits = 0,
  chosen,
  place,
  more,
  settled = false,
  current = false,
  runsOn = true,
  depth,
  nest,
  fold,
  started,
  look = AGENT_ROW_LOOK.LIST,
  onPress,
  onOpenPullRequest,
}: {
  /** The agent, and where the list carries them its workspace and its checkout, which a Manager's Settings names. */
  agent: AgentSummary & Partial<Pick<ListedAgent, "workspaceId" | "repository">>;
  /** The agents control its menu acts through, which gives its models and the member's devices too. */
  agents: AgentsControl;
  /** Whether the list is on screen, which its menu and its Archive's question ask on. */
  shown: boolean;
  /** What it is called and what its card says, which its pull request's card names too. */
  subject: AgentSubject;
  /** Epoch milliseconds it last moved (`agentLastMovedAt`). */
  at: number;
  /** The card the row hangs; none where the place hangs none. */
  card: ReactNode | undefined;
  pullRequest: AgentPullRequest | undefined;
  /** How many of its threads wait on the developer. */
  waits?: number | undefined;
  /** The selection it stands in, where it is one of several its list chose (`AgentsSelection.chosenOf`), whose menu it offers instead of its own; none otherwise. */
  chosen: ChosenRows | undefined;
  /** Where it stands in its list's run of rows, where the list draws only those near the view (`VirtualRows`). */
  place?: VirtualRowPlace | undefined;
  /** Whether it draws its ⋯, as its list does. */
  more?: boolean | undefined;
  /** Whether it stands settled beside the agents still listed, its name in the muted ink: an archived agent. */
  settled?: boolean | undefined;
  /** Whether it is the agent its window stands open on, its own page, in the current fill, as a sidebar marks its open row. */
  current?: boolean | undefined;
  /** Whether it says where it runs, Cloud or the device, as every list but the sidebar's Managers does; its failed mark stands either way. */
  runsOn?: boolean | undefined;
  /** How deep it stands nested under the agent that started it: at the top unless said. */
  depth?: number | undefined;
  /** Where it stands among the agents nested beside it, in a list that nests them; none in one that nests none. */
  nest?: ListRowNest | undefined;
  /** The agents it started, nested under it, which it folds; none where it started none. */
  fold?: ListRowFold | undefined;
  /** Where the agents it started stand, at every depth; none where it started none. */
  started?: StartedAgentsStanding | undefined;
  /** How it is drawn: in a task list's columns, or as a sidebar task's row. */
  look?: AgentRowLook | undefined;
  /** Opens the agent, as its pull request's card offers too. */
  onPress: () => void;
  onOpenPullRequest: () => void;
}): React.JSX.Element {
  const { models, macs } = agents;
  const changesPeople = useChangesPeople(changesAddressOf(pullRequest?.url));
  const people = pullRequest === undefined ? undefined : peopleOf(changesPeople, pullRequest);
  const { name } = subject;

  const actions = useAgentActions(agent, agents, {
    label: name,
    shown,
    terminals: { onOpenTerminal: undefined },
    faceIn: FACE_IN.EDITOR,
  });

  const staged = useQuery({ ...appStateQuery, select: selectFixtureStaged }).data === true;
  const markedUnread = useChatMarkedUnread(agent.id);
  const taskUnread = useUnreadTasks({ staged });

  const sidebarTask = useTaskListRow(
    useTaskListCollections().tasks,
    look === AGENT_ROW_LOOK.SIDEBAR && !isManager(agent) ? (agent.taskId ?? undefined) : undefined,
  );

  const selectPinned = useMemo(() => selectAgentPinned(agent.id), [agent.id]);
  const pinned = useQuery({ ...appStateQuery, select: selectPinned }).data === true;
  const onPin = useAgentPinWrite();
  const signedIn = useQuery({ ...appStateQuery, select: selectSignedIn }).data !== undefined;
  const sections = useSectionDialogs({ signedIn }, shown);
  const rowPlace = useRowPlace();

  // Note that the developer's machines' asks for the agent count as needing them beside its threads.
  const asked = machineAsksByAgent(useMachineAsks()).get(agent.id) ?? 0;
  const press = useRef<HTMLButtonElement | null>(null);
  // The sidebar row's item, its press's parent, whose keys it hears while focused; none in a list's columns, whose row offers no keys of its own, as a task list's does not.
  const item = useRef<HTMLElement | null>(null);
  const { rename } = actions;
  const editing = rename?.editing === true;
  const endedByKey = useRefocusAfterEdit(editing, press);

  // Note that a sidebar row's press is handed by a callback, its item instead while it is renamed.
  const holdPress = useCallback((held: HTMLElement | null) => {
    press.current = held instanceof HTMLButtonElement ? held : null;
    item.current = held?.parentElement ?? null;
  }, []);

  // P on a focused sidebar row pins it, as on a task's row; an archived agent's row offers no Pin, and none offers U or S, having no read mark or Status of its own to change.
  const rowSubject = useFocusedRowKeys(
    item,
    actions.subject,
    undefined,
    agent.archivedAt === undefined ? () => onPin(agent.id, !pinned) : undefined,
  );

  // Note that the sidebar row's menu prints the keys reaching the row, as a sidebar task's does, and a list's prints those reaching the agent wherever it is drawn.
  const menuSubject = look === AGENT_ROW_LOOK.SIDEBAR ? rowSubject : actions.subject;

  const { face } = actions;
  const edit = useRef<InlineEditHandle | null>(null);
  const well = useRef<HTMLButtonElement | null>(null);
  const [within] = useState<readonly RefObject<HTMLElement | null>[]>(() => [well]);

  const glyph =
    editing && face !== undefined ? (
      <RecentManagerFaceWell
        ref={well}
        face={agent.face}
        open={face.picking}
        onOpenChange={(open, away) => {
          face.onPicking(open);

          // Note that a press away from the picker took the focus before it put the picker away, so it ends the edit here.
          if (away) edit.current?.leave();
        }}
        onChange={face.onPick}
        size={BUTTON_SIZE.COMPACT}
        finalFocus={() => edit.current?.field()}
      />
    ) : (
      <AgentGlyph agent={agent} />
    );

  const waiting = <WaitingCount count={waits + asked} />;

  const working =
    started === undefined ? null : (
      <WorkingCount
        count={started.working}
        words={startedShown(started.working, STARTED_STANDING.WORKING)}
        label={startedHeard(started.working, STARTED_STANDING.WORKING)}
      />
    );

  const pullRequestChip =
    pullRequest === undefined ? null : (
      <ReplayMask>
        <PullRequestChip
          pullRequest={pullRequest}
          card={
            <PullRequestCard
              pullRequest={pullRequest}
              place={{ taskId: agent.taskId }}
              lines={pullRequest}
              opener={people?.author ?? openerOf(pullRequest)}
              agent={{ subject, models, onOpen: onPress }}
              reviewers={people?.reviewers}
            />
          }
          onOpen={onOpenPullRequest}
        />
      </ReplayMask>
    );

  const runsOnMark = runsOn ? <RunsOnPlace agent={agent} devices={macs} /> : null;

  const endMark =
    agentEndMark(agent, true) ??
    (started === undefined || started.failed === 0
      ? null
      : failedUnderMark(startedHeard(started.failed, STARTED_STANDING.FAILED)));

  const editor = editing ? (
    <InlineEdit
      value={rename.asked ?? name}
      label="Agent name"
      maxLength={AGENT_BOUNDS.MAX_TITLE_CHARS}
      editing
      holding={face?.picking === true}
      within={within}
      ref={edit}
      onEnd={(end) => {
        endedByKey(end.byKey);
        rename.end(end.value);
      }}
    />
  ) : undefined;

  const note = rename?.refused === true ? RENAME_FAILED : undefined;

  const menu = editing
    ? undefined
    : chosen !== undefined
      ? chosenRowMenu(AGENT_THING, chosen, shown)
      : rowMenu(
          AGENT_THING,
          withRowMoves(
            agentRowMenuGroups(rowDoors(actions.doors), {
              subject: menuSubject,
              pin: pinEntries(agent, pinned, onPin, menuSubject),
              section: sectionEntry(agent, pinned, { dialogs: sections, name }),
            }),
            rowPlace,
          ),
          shown,
          true,
        );

  // A sidebar row of an agent on a task reads unread by its task's mark, which is what holds it in the sidebar; a Manager's by its chat.
  const unread =
    sidebarTask === undefined
      ? !staged && (!current || markedUnread) && managerChatUnread(agent)
      : taskUnread(sidebarTask);

  const hint = card === undefined || editing ? undefined : { Hint: RowHint, label: name };

  const row =
    look === AGENT_ROW_LOOK.SIDEBAR ? (
      <>
        <ListRow
          ref={holdPress}
          density={LIST_DENSITY.DENSE}
          ink={LIST_ROW_INK.SIDEBAR}
          leading={glyph}
          leadingControl={editing && face !== undefined}
          title={
            editor ?? (
              <OneLine words={name}>
                <ReplayMask>{name}</ReplayMask>
              </OneLine>
            )
          }
          description={note === undefined ? undefined : <span>{note}</span>}
          // Note that the pull request's chip presses for itself, so the metadata stands beside the row's press rather than inside it.
          metaPresses
          meta={
            editing ? null : (
              <span className={SIDEBAR_ROW_TIME}>
                {waiting}
                {working}
                {pullRequestChip}
                <ReplayMask>
                  {runsOnMark}
                  {endMark}
                </ReplayMask>
                <Time at={at} hint={false} />
              </span>
            )
          }
          current={current ? LIST_ROW_CURRENT.PAGE : undefined}
          unread={unread}
          muted={settled}
          hint={hint}
          onPress={editing ? undefined : onPress}
          menu={menu}
          more={more}
          place={place}
          depth={depth}
          nest={nest}
          fold={fold}
        />
        {actions.dialog}
        {sections.dialog}
      </>
    ) : (
      <TaskRow
        taskId={agent.id}
        name={name}
        cells={AGENT_ROW_CELLS}
        content={{
          [TASK_ROW_CELL.STATUS]: <TaskRowGlyph>{glyph}</TaskRowGlyph>,
          [TASK_ROW_CELL.WAITING]: waiting,
          [TASK_ROW_CELL.SUB_TASKS]: working,
          [TASK_ROW_CELL.PULL_REQUESTS]: pullRequestChip,
          [TASK_ROW_CELL.AGENTS]: (
            <ReplayMask>
              {runsOnMark}
              {endMark}
            </ReplayMask>
          ),
          [TASK_ROW_CELL.UPDATED]: <Time at={at} hint={false} />,
        }}
        editor={editor}
        note={note}
        menu={menu}
        more={more}
        settled={settled}
        unread={unread}
        current={current}
        hint={hint}
        onOpen={onPress}
        pressRef={press}
        place={place}
        depth={depth}
        nest={nest}
        fold={fold}
      >
        {actions.dialog}
        {sections.dialog}
      </TaskRow>
    );

  return card === undefined ? row : <RowHintOptions card={card}>{row}</RowHintOptions>;
}
