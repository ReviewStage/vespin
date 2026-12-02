import type { ListedAgent } from "@repo/features/agent-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  TASK_SECTION_BOUNDS,
  TASK_SECTION_ICON_KIND,
  TASK_SECTION_WRITE,
  type TaskSection,
  type TaskSectionIcon,
  type TaskSections,
  type TaskSectionWrite,
} from "@repo/features/task-section-wire";
import {
  type DrawnSection,
  NEW_SECTION,
  placeMemberWrites,
  REMOVE_FROM_SECTION,
  restoreWrites,
  SECTION_DELETED,
  SECTION_ICON_ACT,
  type SectionManager,
  type SectionMember,
  sectionMoveWrites,
  sectionOfMember,
  sectionRows,
  undeleteWrites,
  unplaceWrite,
  workspaceSections,
} from "@repo/features/task-sections-model";
import { countWords, TERM } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  type DialogConfirm,
  FormField,
  GAP,
  GroupHeader,
  type GroupHeaderEditEnd,
  GroupHeaderEditor,
  type GroupHeaderEditorHandle,
  Inline,
  LAYOUT_ELEMENT,
  MoreButton,
  NOTE_LINE_LOOK,
  NoteLine,
  nextRowOrHead,
  Skeleton,
  SkeletonRegion,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextField,
  TrashIcon,
  useConfirmDialog,
  useMenu,
} from "@repo/ui";
import { FolderPlusIcon, GLYPH, SmilePlusIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useCoarsePointer } from "../coarse-pointer.js";
import { commandAction, commandHead, PANEL_COMMAND } from "../command-items.js";
import { sameAnswer, useConfirmAct } from "../confirm-act.js";
import { confirmFailure } from "../failure-report.js";
import { usePhoneRoom } from "../stage-room.js";
import { useSectionWrites, useTaskSections } from "../tasks/use-pin-writes.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { pressWrite, type RowDoors, type UndoWrite } from "../undo-stack.js";
import { ActionMenu, type MenuAction, type MenuEntry } from "./action-menu.js";
import { type RowPlace, useRowMoveKeys, withRowMoves } from "./row-moves.js";
import { SectionIconWell, sectionGlyph } from "./section-icon-picker.js";
import { AgentRun, SidebarAgentGroupsContext } from "./sidebar-agent-rows.js";
import { SIDEBAR_SECTION_SLOT, sidebarHead } from "./sidebar-fold.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import type { SidebarRunsPlace } from "./sidebar-run.js";
import { useFormDialog } from "./use-form-dialog.js";
import { useRowDrag } from "./use-row-drag.js";

/**
 * sidebar-sections.tsx -- the account's own sections in the sidebar, between Pinned and Managers: each a title, and an icon where one was chosen, over the agents kept in it, named and renamed in place, the dialog that makes one where no head is in sight, and the Move to section of an agent's menu.
 *
 * A section is the reader's own (`task-section-wire.ts`), so nothing here
 * is a teammate's. Each stands under a header, its icon or its title alone
 * where it has none, folded and kept on this device, with Rename and Change
 * icon, which turn its head into its editor in place (`GroupHeaderEditor`),
 * the icon well in the glyph's cell and the name where the title stood, and
 * Delete section on its ⋯ and a right-click; New section on the Managers
 * head names a new one the same way, at the foot of the sections. Its rows
 * are the agents the reader put in it, a Manager's with the agents working
 * under it nested beneath (`sidebar-agent-rows.tsx`), in the order dragged;
 * a task kept in one by an older build is kept, but drawn nowhere. A row is
 * dragged within its section, into another, onto Managers, which takes it
 * out of every section, or onto Pinned, which pins it there and takes it
 * out of every section too (`use-row-drag.ts`'s drop zones); a section is
 * dragged among the others by its header. Every change is drawn at once and
 * kept on the account (`use-pin-writes.ts`'s `useSectionWrites`). Deleting
 * a section deletes no agent and asks nothing: it happens at once, and its
 * toast's Undo makes the section again under its id, with its title and
 * icon, where it stood, holding the rows it held that no other section has
 * taken since.
 */

/** The zone Pinned is as a drop zone, which pins a task where it is let go and takes it out of every section. */
export const PINNED_DROP_ZONE = "pinned";

/** What a press must land in to drag a section rather than one of its tasks. */
const SECTION_HANDLE = ".ui-group-header-head";

/** Why a blank title was not kept. */
const TITLE_ASKED = "Name the section.";

/** What the dialog was opened to do: make a section in a workspace, perhaps with more written with it, and the words saying what moves into it. */
interface SectionAsk {
  readonly workspaceId: string;
  readonly after: ((sectionId: string) => readonly TaskSectionWrite[]) | undefined;
  readonly moving: ReactNode;
}

/** The section dialog's doors, and the card it opens. */
export interface SectionDialogs {
  /**
   * Opens New section in a workspace; `after` is what to write with the
   * section once made, a task moved into it, and `moving` says what that
   * moves, as `movesInto` words it.
   */
  askNew: (
    workspaceId: string,
    after?: (sectionId: string) => readonly TaskSectionWrite[],
    moving?: ReactNode,
  ) => void;
  /** Deletes a section, focus going on from `from`, the control its menu was opened from, to the section after it, or the first. */
  askDelete: (section: TaskSection, from: HTMLElement | null) => void;
  /**
   * Writes `writes`, which move `members`, tasks or Managers, into the
   * section `movedTo`, or out of every section under null, and answers with
   * one toast whose Undo puts each back where it stood. `members` are only
   * those that move.
   */
  move: (
    members: readonly SectionMember[],
    movedTo: string | null,
    writes: readonly TaskSectionWrite[],
  ) => void;
  /** The sections the account made, as the window lists them (`use-pin-writes.ts`). */
  sections: TaskSections;
  /** Writes a drag's or a menu's changes to the sections, in order, asking nothing and offering no Undo. */
  write: (writes: readonly TaskSectionWrite[]) => void;
  dialog: React.JSX.Element;
}

/** The write that makes a section titled `title` in a workspace under a new id, wearing `icon` where one was chosen. */
function createWrite(workspaceId: string, title: string, icon: TaskSectionIcon | undefined) {
  return {
    kind: TASK_SECTION_WRITE.CREATE,
    id: crypto.randomUUID(),
    workspaceId,
    title,
    ...(icon === undefined ? undefined : { icon }),
  } satisfies TaskSectionWrite;
}

/** The writes the dialog's answer makes: the section, then what was asked to be written with it. */
function answerWrites(ask: SectionAsk, title: string, icon: TaskSectionIcon | undefined) {
  const made = createWrite(ask.workspaceId, title, icon);

  return [made, ...(ask.after?.(made.id) ?? [])];
}

/** What New section says moves into the section it makes: a task or a Manager by its name, or how many tasks. */
export function movesInto(count: number, name?: string): ReactNode {
  if (count === 1 && name !== undefined) {
    return (
      <>
        “<ReplayMask>{name}</ReplayMask>” moves into it
      </>
    );
  }

  return `${count} tasks move into it`;
}

/** What the toast says once rows were moved into the section titled, or out of every section where there is none: one by no noun, so a Manager's reads as a task's. */
function movedNote(count: number, title: string | null): string {
  if (title === null) {
    return count === 1
      ? "Removed from its section"
      : `${countWords(count, TERM.TASK)} removed from their sections`;
  }

  return count === 1 ? `Moved to ${title}` : `${countWords(count, TERM.TASK)} moved to ${title}`;
}

/** How a section's write is sent: the caller's `onWriteSections`, behind the act it rides. */
type SectionsSend = RowDoors<TaskSections, typeof ACT_KIND.TASKS_WRITE_SECTION>["send"];

/** Sends `writes` on `send`, where there are any. */
function sentWrites(send: SectionsSend, writes: readonly TaskSectionWrite[]): Promise<void> {
  const [first, ...rest] = writes;

  if (first === undefined) return Promise.resolve();

  return send({ writes: [first, ...rest] }).then(() => undefined);
}

/** A section deleted: the section, and the sections as they stood before. */
interface SectionDeleted {
  readonly section: TaskSection;
  readonly before: TaskSections;
}

/** Tasks or Managers moved into a section, or out of every section under null: those that move, and the writes that move them. */
interface SectionMove {
  readonly members: readonly SectionMember[];
  readonly movedTo: string | null;
  readonly writes: readonly TaskSectionWrite[];
}

/** A move as a press read it, with the sections before and the title of the section it moves into, none for out of every section. */
interface SectionMoved extends SectionMove {
  readonly before: TaskSections;
  readonly title: string | null;
}

/** Whether `section` stands among `sections`. */
function sectionStands(sections: TaskSections, sectionId: string): boolean {
  return sections.sections.some((section) => section.id === sectionId);
}

/**
 * The section writes ⌘Z takes back, which ask nothing first since each can
 * be put back: a section deleted, made again only while it is still gone,
 * and rows moved, put back while any still stands where the move put it.
 * A refusal is said by `onWriteSections` itself, which draws each write at
 * once, so none is said here.
 */
const SECTION_UNDO = {
  DELETE: {
    words: SECTION_DELETED,
    glyph: GLYPH.DELETE,
    unmasked: () => true,
    kind: ACT_KIND.TASKS_WRITE_SECTION,
    read: (before, section) => ({ section, before }),
    act: (send, { section }) =>
      sentWrites(send, [{ kind: TASK_SECTION_WRITE.DELETE, id: section.id }]),
    undo: (send, { section, before }, now) =>
      sentWrites(send, undeleteWrites(before, now, section, Date.now())),
    holds: (now, { section }) => !sectionStands(now, section.id),
    undone: (now, { section }) => sectionStands(now, section.id),
    refused: () => undefined,
    surface: FAILURE_SURFACE.SECTION_WRITE,
  } satisfies UndoWrite<
    TaskSections,
    TaskSection,
    SectionDeleted,
    typeof ACT_KIND.TASKS_WRITE_SECTION,
    void
  >,
  MOVE: {
    words: ({ members, title }) => movedNote(members.length, title),
    glyph: GLYPH.MOVE,
    // Note that a move out of every section names no section, so its words are all the app's own.
    unmasked: ({ title }) => title === null,
    kind: ACT_KIND.TASKS_WRITE_SECTION,
    read: (before, move) => {
      if (move.members.length === 0) return undefined;

      const title =
        move.movedTo === null
          ? null
          : (before.sections.find((section) => section.id === move.movedTo)?.title ?? "");

      return { ...move, before, title };
    },
    act: (send, { writes }) => sentWrites(send, writes),
    undo: (send, { before, members, movedTo }, now) =>
      sentWrites(send, restoreWrites(before, now, members, movedTo, Date.now())),
    holds: (now, { members, movedTo }) =>
      members.some((member) => (sectionOfMember(now, member) ?? null) === movedTo),
    undone: (now, { before, members }) =>
      members.every((member) => sectionOfMember(now, member) === sectionOfMember(before, member)),
    refused: () => undefined,
    surface: FAILURE_SURFACE.SECTION_WRITE,
  } satisfies UndoWrite<
    TaskSections,
    SectionMove,
    SectionMoved,
    typeof ACT_KIND.TASKS_WRITE_SECTION,
    void
  >,
} as const;

/**
 * New section's dialog, standing only while `surfaceOpen` and an account is
 * signed in, for where no sidebar head is in sight to name one in place:
 * Move to section's New section, from a task's menu, a selection's, or a section's Move all. It asks a name, held to the wire's
 * bound, beside the icon well, and says what moves into the section; Enter
 * in the name answers. And Delete section and every move into or out of a
 * section, which ask nothing and offer Undo, as an act that reaches only the
 * reader does. Every answer is drawn at once, so the card never waits on the
 * service. Note that an Undo reads the sections as they stand when it is
 * pressed (`latest`), since it lands renders after the act.
 */
export function useSectionDialogs(
  tasks: Pick<TasksControl, "signedIn">,
  surfaceOpen: boolean,
): SectionDialogs {
  const taskSections = useTaskSections();
  const onWriteSections = useSectionWrites();
  const [ask, setAsk] = useState<SectionAsk | undefined>(undefined);
  const [title, setTitle] = useState("");
  const [icon, setIcon] = useState<TaskSectionIcon | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const field = useRef<HTMLInputElement | null>(null);
  const latest = useRef({ taskSections, onWriteSections });
  latest.current = { taskSections, onWriteSections };

  // Note that a section's write is drawn at once and its refusal said by
  // `onWriteSections` itself, so the door answers kept as it sends.
  const doors: RowDoors<TaskSections, typeof ACT_KIND.TASKS_WRITE_SECTION> = {
    rows: () => latest.current.taskSections,
    send: ({ writes }) => {
      latest.current.onWriteSections(writes);

      return Promise.resolve(true);
    },
  };

  const writing = useMutation({
    mutationFn: (): Promise<ActionResult> => {
      const trimmed = title.trim();

      if (trimmed === "" || ask === undefined) {
        return Promise.resolve({ status: ACTION_RESULT_STATUS.REJECTED, reason: TITLE_ASKED });
      }

      onWriteSections(answerWrites(ask, trimmed, icon));

      return Promise.resolve({ status: ACTION_RESULT_STATUS.ACCEPTED });
    },
  });

  const confirmAct = useConfirmAct(writing, {
    send: () => writing.mutateAsync(),
    answered: sameAnswer,
  });

  const confirm: DialogConfirm = useConfirmDialog(
    { subject: tasks.signedIn, surfaceOpen },
    confirmAct,
    confirmFailure(FAILURE_SURFACE.SECTION_WRITE),
  );

  const blank = title.trim() === "";
  const form = useFormDialog(confirm, !blank);

  const dialog = (
    <Dialog
      open={form.open}
      title={NEW_SECTION}
      replayUnmasked
      busy={form.settling}
      refused={form.refusal !== undefined}
      initialFocus={field}
      onDismiss={form.dismiss}
      restoreTo={nextRowOrHead}
      actions={
        <DialogActions
          onCancel={form.dismiss}
          act={{
            verb: "Create section",
            tone: DIALOG_TONE.PRIMARY,
            running: "Creating section",
            ...form.act,
          }}
        />
      }
    >
      <Stack gap={GAP.TIGHT}>
        <FormField label="Name" error={form.refusal}>
          {(control) => (
            <Inline gap={GAP.CONTROL}>
              <SectionIconWell
                icon={icon}
                open={picking}
                onOpenChange={setPicking}
                onIcon={setIcon}
                variant={BUTTON_VARIANT.OUTLINE}
                disabled={form.settling}
              />
              <div className="section-dialog-name min-w-0 flex-auto">
                <TextField
                  ref={field}
                  field={control}
                  spellCheck={false}
                  placeholder="Launch week"
                  maxLength={TASK_SECTION_BOUNDS.MAX_TITLE_CHARS}
                  value={title}
                  disabled={form.settling}
                  // Note that Enter on a blank name is asked anyway, so the field says why it was not kept.
                  onEnter={blank ? confirm.run : form.submit}
                  onChange={(next) => {
                    setTitle(next);

                    // Note that a refused answer has settled, so the refusal alone holds
                    // the card up: the question is asked again rather than cleared, or
                    // the first key typed after it would close the card.
                    if (confirm.rejection !== undefined) confirm.ask();
                  }}
                />
              </div>
            </Inline>
          )}
        </FormField>
        {ask?.moving === undefined ? null : (
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {ask.moving}
          </Text>
        )}
      </Stack>
    </Dialog>
  );

  return {
    askNew: (workspaceId, after, moving) => {
      setAsk({ workspaceId, after, moving });
      setTitle("");
      setIcon(undefined);
      setPicking(false);
      confirm.ask();
    },
    askDelete: (section, from) => {
      // Note that focus goes on to the section beside it now, while this one
      // still stands, rather than falling to the window as it is taken away.
      if (from !== null) nextRowOrHead(from)()?.focus({ preventScroll: true });
      void pressWrite(SECTION_UNDO.DELETE, doors, section);
    },
    move: (members, movedTo, writes) => {
      void pressWrite(SECTION_UNDO.MOVE, doors, { members, movedTo, writes });
    },
    sections: taskSections,
    write: onWriteSections,
    dialog,
  };
}

/** What the sidebar names in place: a section being made in a workspace, from the control that asked, or one being renamed, its picker open where Change icon or Add icon asked. */
type InPlace =
  | {
      readonly kind: typeof TASK_SECTION_WRITE.CREATE;
      readonly workspaceId: string;
      readonly from: HTMLElement | null;
    }
  | {
      readonly kind: typeof TASK_SECTION_WRITE.EDIT;
      readonly sectionId: string;
      readonly picking: boolean;
    };

/** The sidebar's naming in place: what is being named, if anything, and the section whose head takes the focus once its edit ends by a key. */
export interface SectionEdits {
  readonly inPlace: InPlace | undefined;
  readonly focusing: string | undefined;
  /** Stands a new section's editor at the foot of the workspace's sections; Escape hands the focus back to `from`. */
  beginCreate: (workspaceId: string, from: HTMLElement | null) => void;
  /** Turns a section's head into its editor, its icon's picker open where `picking`. */
  beginEdit: (sectionId: string, picking: boolean) => void;
  /** Ends the naming, the focus going to the head of `focus` where it names a section. */
  end: (focus?: string) => void;
  /** Says the head asked for has the focus. */
  focused: () => void;
}

/** The sidebar's naming in place, one thing at a time. */
export function useSectionEdits(): SectionEdits {
  const [inPlace, setInPlace] = useState<InPlace | undefined>(undefined);
  const [focusing, setFocusing] = useState<string | undefined>(undefined);

  return {
    inPlace,
    focusing,
    beginCreate: (workspaceId, from) =>
      setInPlace({ kind: TASK_SECTION_WRITE.CREATE, workspaceId, from }),
    beginEdit: (sectionId, picking) =>
      setInPlace({ kind: TASK_SECTION_WRITE.EDIT, sectionId, picking }),
    end: (focus) => {
      setInPlace(undefined);

      if (focus !== undefined) setFocusing(focus);
    },
    focused: () => setFocusing(undefined),
  };
}

/** Whether two icons, either perhaps none, are the same: one emoji, or one glyph in one color. */
function sameIcon(a: TaskSectionIcon | undefined, b: TaskSectionIcon | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;

  if (a.kind === TASK_SECTION_ICON_KIND.EMOJI) {
    return b.kind === TASK_SECTION_ICON_KIND.EMOJI && a.emoji === b.emoji;
  }

  return b.kind === TASK_SECTION_ICON_KIND.GLYPH && a.glyph === b.glyph && a.color === b.color;
}

/**
 * A section's head being named in place: the icon well in the glyph's cell,
 * its picker open from the start where `picking`, and the name field in the
 * label's place, opened over `title`. How it ended is heard with the icon
 * chosen meanwhile.
 */
function SectionEditor({
  title,
  icon,
  picking,
  onEnd,
}: {
  title: string;
  icon: TaskSectionIcon | undefined;
  picking: boolean;
  onEnd: (end: GroupHeaderEditEnd, icon: TaskSectionIcon | undefined) => void;
}): React.JSX.Element {
  const [chosen, setChosen] = useState(icon);
  const [open, setOpen] = useState(picking);
  const editor = useRef<GroupHeaderEditorHandle | null>(null);

  return (
    <GroupHeaderEditor
      ref={editor}
      value={title}
      label="Section name"
      placeholder="Section name"
      maxLength={TASK_SECTION_BOUNDS.MAX_TITLE_CHARS}
      holding={open}
      glyph={
        <SectionIconWell
          icon={chosen}
          open={open}
          onOpenChange={(next, away) => {
            setOpen(next);

            // Note that a press away from the picker took the focus before it put the picker away, so it ends the edit here.
            if (away) editor.current?.leave();
          }}
          onIcon={setChosen}
          size={BUTTON_SIZE.COMPACT}
        />
      }
      onEnd={(end) => onEnd(end, chosen)}
    />
  );
}

/** The New section row of a menu, which asks for a section and runs `onSelect`'s ask. */
export function newSectionAction(onSelect: () => void): MenuAction {
  return { label: NEW_SECTION, icon: <FolderPlusIcon />, onSelect };
}

/** What a row's one Move to is called once it holds the sections, as a task's and a Manager's menus both say it. */
export const MOVE_TO = "Move to";

/**
 * The Move to section of a task's menu, or a Manager's: its workspace's
 * sections, the one it stands in checked, New section to make one with it
 * in it, and Remove from section while it stands in one. One moved here
 * lands on top of its new section, as one dragged onto its header would,
 * and the toast it answers with offers Undo.
 */
export function moveToSectionEntry(
  member: SectionMember,
  workspaceId: string,
  dialogs: Pick<SectionDialogs, "askNew" | "move" | "sections">,
  /** Its name, which New section's card names. */
  name: string,
): MenuEntry {
  const state = dialogs.sections;
  const standing = sectionOfMember(state, member);

  const put = (sectionId: string) =>
    placeMemberWrites(sectionRows(state, sectionId), member, sectionId, 0, Date.now());

  const sections = workspaceSections(state, workspaceId).map((section): MenuAction => {
    const glyph = sectionGlyph(section.icon);

    return {
      label: section.title,
      key: section.id,
      replayMasked: true,
      ...(glyph === undefined ? undefined : { icon: glyph }),
      checked: section.id === standing,
      onSelect: () => {
        if (section.id !== standing) dialogs.move([member], section.id, put(section.id));
      },
    };
  });

  const remove: MenuAction[] =
    standing === undefined
      ? []
      : [
          {
            label: REMOVE_FROM_SECTION,
            onSelect: () => dialogs.move([member], null, [unplaceWrite(member)]),
          },
        ];

  return {
    ...commandHead(PANEL_COMMAND.MOVE_TO_SECTION),
    items: [
      ...sections,
      newSectionAction(() => dialogs.askNew(workspaceId, put, movesInto(1, name))),
      ...remove,
    ],
  };
}

/** What every section is drawn with. */
interface SectionContext {
  readonly tasks: SidebarTasksControl;
  readonly dialogs: SectionDialogs;
  /** What the sidebar names in place. */
  readonly edits: SectionEdits;
  /** Whether the sidebar is in sight, which the menus close without. */
  readonly inSight: boolean;
  readonly folded: (sectionId: string) => boolean;
  readonly onToggle: (sectionId: string) => void;
  /** Where the column's runs of rows stand (`SidebarRun`). */
  readonly runs: SidebarRunsPlace;
  /** Hears an agent's row let go over another zone: a section by its id, Managers, or Pinned. */
  readonly onDropAgent: (agent: ListedAgent, zone: string, at: number) => void;
  /** Hears a row lifted into a drag and that drag ended, while which an empty Pinned stands to take it. */
  readonly onCarried: (carried: boolean) => void;
}

/**
 * A section's menu: Rename and Change icon (Add icon where it wears none),
 * which name it in place, its head turning into its editor, the icon's
 * picker open for Change icon; then Delete section, which leaves every row
 * where it stands and offers Undo.
 */
function sectionActionGroups(
  drawn: DrawnSection,
  context: SectionContext,
  opener: React.RefObject<HTMLElement | null>,
): MenuEntry[][] {
  const { section } = drawn;
  const { dialogs, edits } = context;

  const edit: MenuEntry[] = [
    commandAction(PANEL_COMMAND.RENAME, () => edits.beginEdit(section.id, false), undefined),
    {
      label: section.icon === undefined ? SECTION_ICON_ACT.ADD : SECTION_ICON_ACT.CHANGE,
      icon: <SmilePlusIcon />,
      onSelect: () => edits.beginEdit(section.id, true),
    },
  ];

  const remove: MenuEntry[] = [
    {
      label: "Delete section",
      icon: <TrashIcon />,
      onSelect: () => dialogs.askDelete(section, opener.current),
    },
  ];

  return [edit, remove];
}

/**
 * A section's agents as drawn open or folded: open, every one in the
 * section's order, each Manager's agents nested under it, dragged among its
 * own and out of it; folded, only the one standing, which a drop over lands
 * on top of rather than among.
 */
function SectionRows({
  drawn,
  context,
  agents,
  folded,
}: {
  drawn: DrawnSection;
  context: SectionContext;
  /** The agents it draws, each with its entry, in the section's order. */
  agents: readonly SectionManager[];
  folded: boolean;
}): React.JSX.Element {
  const tops = useMemo(() => agents.map(({ agent }) => agent), [agents]);
  const order = useMemo(() => drawn.managers.map(({ entry }) => entry), [drawn.managers]);
  const sectionId = drawn.section.id;

  // Note that a move lands the row's entry beside the entry of the row it was let go among.
  const move = folded
    ? undefined
    : (from: number, to: number) => {
        const moving = agents[from]?.entry;
        const beside = agents[to]?.entry;

        if (moving === undefined || beside === undefined) return;
        context.dialogs.write(
          placeMemberWrites(order, moving, sectionId, order.indexOf(beside), Date.now()),
        );
      };

  return (
    <ReplayMask>
      <AgentRun
        tops={tops}
        tasks={context.tasks}
        shown={context.tasks.shown && context.inSight}
        runs={context.runs}
        drops={!folded}
        onMove={move}
        onDropOut={context.onDropAgent}
        onCarried={context.onCarried}
      />
    </ReplayMask>
  );
}

/** The widths of the rows' names while the list is first read, uneven as names are. */
export const LIST_SKELETON = ["72%", "54%", "64%", "46%"] as const;

/** A section's rows while the list is first read: one row's room, since how many it holds is not known yet. */
const SECTION_SKELETON = LIST_SKELETON.slice(0, 1);

/**
 * Agent rows while the list is first read, the sidebar's groups and each of
 * its sections alike: a row's room and its name's type for each block, one
 * line as a row's name is, so the rows land where the blocks stood.
 */
export function AgentRowsSkeleton({ widths }: { widths: readonly string[] }): React.JSX.Element {
  return (
    <SkeletonRegion label="Reading your agents…">
      <div className="sidebar-skeleton">
        {widths.map((width) => (
          <div key={width} className="sidebar-skeleton-row">
            <Skeleton width={width} />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

/**
 * What a section draws in place of its rows while it holds none: a row's
 * skeleton while the list is first read, nothing where it could not be read,
 * which the list's own line says, and once read a word that agents are
 * dragged in; nothing while it draws rows. Note that under a finger, which
 * drags no row in, an empty section stands as its header alone, as the iOS
 * app's does.
 */
function SectionFoot({
  drawn,
  tasks,
}: {
  drawn: DrawnSection;
  tasks: SidebarTasksControl;
}): React.JSX.Element | null {
  const coarse = useCoarsePointer();

  if (drawn.managers.length > 0 || tasks.listFailed) return null;

  if (!tasks.listRead) return <AgentRowsSkeleton widths={SECTION_SKELETON} />;

  if (coarse) return null;

  return (
    <div className={SIDEBAR_SECTION_SLOT}>
      <NoteLine look={NOTE_LINE_LOOK.INSET}>Drag agents here</NoteLine>
    </div>
  );
}

/** One section: its header, its menu, and its agents. */
function SidebarSection({
  drawn,
  context,
  place,
}: {
  drawn: DrawnSection;
  context: SectionContext;
  /** Where the section stands among the sections, which its menu moves it from under a finger. */
  place: RowPlace;
}): React.JSX.Element {
  const { section } = drawn;
  const { tasks } = context;
  const folded = context.folded(section.id);
  const groups = useContext(SidebarAgentGroupsContext);
  const openAgent = tasks.agentView.agentId;

  // The open agent's row stands under the fold, and a Manager's whose agent the window shows.
  const standing = useMemo(
    () =>
      drawn.managers.filter(
        ({ agent }) =>
          agent.id === openAgent ||
          agent.id === groups.shown ||
          (groups.byManager.get(agent.id) ?? []).some((each) => each.id === groups.shown),
      ),
    [drawn.managers, openAgent, groups],
  );

  const rowCount = drawn.managers.length;
  // Note that a phone's header draws no ⋯, its menu a long press away, as the iOS app's is.
  const phone = usePhoneRoom();
  const menu = useMenu(tasks.shown && context.inSight);
  const ellipsis = useRef<HTMLButtonElement | null>(null);
  const groupsOfMenu = sectionActionGroups(drawn, context, ellipsis);
  const glyph = sectionGlyph(section.icon);
  const { edits } = context;
  const root = useRef<HTMLDivElement | null>(null);
  // Note that a head named in place by a key takes the focus back once it is drawn again.
  useLayoutEffect(() => {
    if (edits.focusing !== section.id || edits.inPlace !== undefined) return;
    root.current?.querySelector<HTMLElement>(".ui-group-header-lead")?.focus();
    edits.focused();
  });

  const renaming =
    edits.inPlace?.kind === TASK_SECTION_WRITE.EDIT && edits.inPlace.sectionId === section.id
      ? edits.inPlace
      : undefined;

  const renamed = (end: GroupHeaderEditEnd, icon: TaskSectionIcon | undefined) => {
    edits.end(end.byKey ? section.id : undefined);

    if (!end.kept) return;
    // Note that a name left blank keeps the one it had, as a rename never leaves a section nameless.
    const title = end.value === "" ? section.title : end.value;

    if (title === section.title && sameIcon(icon, section.icon)) return;
    context.dialogs.write([
      { kind: TASK_SECTION_WRITE.EDIT, id: section.id, title, icon: icon ?? null },
    ]);
  };

  return (
    <div ref={root} className="sidebar-repository sidebar-own-section" data-row-drop={section.id}>
      <GroupHeader
        editing={
          renaming === undefined ? undefined : (
            <SectionEditor
              title={section.title}
              icon={section.icon}
              picking={renaming.picking}
              onEnd={renamed}
            />
          )
        }
        {...sidebarHead(
          {
            folded,
            onToggle: () => context.onToggle(section.id),
            count: rowCount,
            noun: TERM.AGENT,
          },
          phone,
        )}
        glyph={glyph}
        label={<ReplayMask>{section.title}</ReplayMask>}
        menuOpen={menu.open !== undefined}
        contextMenu={menu.contextMenu(ellipsis)}
        standing={
          standing.length === 0 ? undefined : (
            <SectionRows drawn={drawn} context={context} agents={standing} folded />
          )
        }
        actions={
          phone ? null : (
            <MoreButton
              ref={ellipsis}
              thing={section.title}
              size={BUTTON_SIZE.COMPACT}
              {...menu.trigger()}
            />
          )
        }
      >
        {rowCount === 0 ? null : (
          <SectionRows drawn={drawn} context={context} agents={drawn.managers} folded={false} />
        )}
        <SectionFoot drawn={drawn} tasks={context.tasks} />
      </GroupHeader>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={`${section.title} actions`}
          replayUnmasked
          menu={menu.drawn}
          groups={withRowMoves(groupsOfMenu, place)}
          onClose={menu.close}
        />
      )}
    </div>
  );
}

/**
 * The account's sections in the listed workspace, between Pinned and Tasks,
 * in the order dragged: a section's header is its handle, so a press on one
 * of its rows drags the row and not the section. A section being made
 * stands at their foot, where it will land, named in place: Return makes
 * it, the focus going to its head, and Escape, or the focus leaving with no
 * name typed, makes nothing.
 */
export function SidebarSections({
  sections,
  workspaceId,
  context,
}: {
  sections: readonly DrawnSection[];
  /** The listed workspace, in whose sections a new one is named in place. */
  workspaceId: string | undefined;
  context: SectionContext;
}): React.JSX.Element | null {
  const order = sections.map((drawn) => drawn.section);

  const move = (from: number, to: number) =>
    context.dialogs.write(sectionMoveWrites(order, from, to));

  const drag = useRowDrag(move, { handle: SECTION_HANDLE });
  const keys = useRowMoveKeys(move);
  const phone = usePhoneRoom();
  const { edits } = context;

  const creating =
    edits.inPlace?.kind === TASK_SECTION_WRITE.CREATE && edits.inPlace.workspaceId === workspaceId
      ? edits.inPlace
      : undefined;

  if (sections.length === 0 && creating === undefined) return null;

  const created = (end: GroupHeaderEditEnd, icon: TaskSectionIcon | undefined) => {
    if (creating === undefined) return;

    if (!end.kept || end.value === "") {
      edits.end();

      if (end.byKey) creating.from?.focus();

      return;
    }

    const made = createWrite(creating.workspaceId, end.value, icon);
    edits.end(end.byKey ? made.id : undefined);
    context.dialogs.write([made]);
  };

  return (
    <nav className="sidebar-group" aria-label="Sections">
      <Stack
        as={LAYOUT_ELEMENT.UL}
        gap={GAP.SECTION}
        className="sidebar-sections"
        onPointerDown={drag}
        {...keys}
      >
        {sections.map((drawn, at) => (
          <li key={drawn.section.id} className="sidebar-sections-item">
            <SidebarSection
              drawn={drawn}
              context={context}
              place={{ at, count: sections.length, onMove: move }}
            />
          </li>
        ))}
        {creating === undefined ? null : (
          <li className="sidebar-sections-item sidebar-sections-new">
            <div className="sidebar-repository sidebar-own-section">
              {/* Note that the new section's field stands in a head of its own, so it holds the place a section's head holds. */}
              <GroupHeader
                {...sidebarHead(undefined, phone)}
                label=""
                editing={
                  <SectionEditor title="" icon={undefined} picking={false} onEnd={created} />
                }
              />
            </div>
          </li>
        )}
      </Stack>
    </nav>
  );
}
