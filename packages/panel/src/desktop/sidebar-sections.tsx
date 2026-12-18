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
import { countWords, loadingWords, TERM } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING } from "@repo/host/held-read";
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
import { inviteFromDemo, useInDemo } from "../demo-invite.js";
import { confirmFailure } from "../failure-report.js";
import { usePhoneRoom } from "../stage-room.js";
import { useSectionWrites, useTaskSections } from "../tasks/use-pin-writes.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { pressWrite, type RowDoors, type UndoWrite } from "../undo-stack.js";
import { ActionMenu, type MenuAction, type MenuEntry } from "./action-menu.js";
import { type RowPlace, useRowMoveKeys, withRowMoves } from "./row-moves.js";
import { SectionIconWell, sectionGlyph } from "./section-icon-picker.js";
import { AgentRun, SidebarAgentGroupsContext, standsUnderFold } from "./sidebar-agent-rows.js";
import { SIDEBAR_SECTION_SLOT, sidebarHead } from "./sidebar-fold.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import type { SidebarRunsPlace } from "./sidebar-run.js";
import { useFormDialog } from "./use-form-dialog.js";
import { useRowDrag } from "./use-row-drag.js";

export const PINNED_DROP_ZONE = "pinned";

const SECTION_HANDLE = ".ui-group-header-head";

const TITLE_ASKED = "Name the section.";

interface SectionAsk {
  readonly workspaceId: string;
  readonly after: ((sectionId: string) => readonly TaskSectionWrite[]) | undefined;
  readonly moving: ReactNode;
}

export interface SectionDialogs {
  askNew: (
    workspaceId: string,
    after?: (sectionId: string) => readonly TaskSectionWrite[],
    moving?: ReactNode,
  ) => void;
  askDelete: (section: TaskSection, from: HTMLElement | null) => void;
  move: (
    members: readonly SectionMember[],
    movedTo: string | null,
    writes: readonly TaskSectionWrite[],
  ) => void;
  sections: TaskSections;
  write: (writes: readonly TaskSectionWrite[]) => void;
  dialog: React.JSX.Element;
}

function createWrite(workspaceId: string, title: string, icon: TaskSectionIcon | undefined) {
  return {
    kind: TASK_SECTION_WRITE.CREATE,
    id: crypto.randomUUID(),
    workspaceId,
    title,
    ...(icon === undefined ? undefined : { icon }),
  } satisfies TaskSectionWrite;
}

function answerWrites(ask: SectionAsk, title: string, icon: TaskSectionIcon | undefined) {
  const made = createWrite(ask.workspaceId, title, icon);

  return [made, ...(ask.after?.(made.id) ?? [])];
}

function movesInto(count: number, name?: string): ReactNode {
  if (count === 1 && name !== undefined) {
    return (
      <>
        “<ReplayMask>{name}</ReplayMask>” moves into it
      </>
    );
  }

  return `${count} tasks move into it`;
}

function movedNote(count: number, title: string | null): string {
  if (title === null) {
    return count === 1
      ? "Removed from its section"
      : `${countWords(count, TERM.TASK)} removed from their sections`;
  }

  return count === 1 ? `Moved to ${title}` : `${countWords(count, TERM.TASK)} moved to ${title}`;
}

type SectionsSend = RowDoors<TaskSections, typeof ACT_KIND.TASKS_WRITE_SECTION>["send"];

function sentWrites(send: SectionsSend, writes: readonly TaskSectionWrite[]): Promise<void> {
  const [first, ...rest] = writes;

  if (first === undefined) return Promise.resolve();

  return send({ writes: [first, ...rest] }).then(() => undefined);
}

interface SectionDeleted {
  readonly section: TaskSection;
  readonly before: TaskSections;
}

interface SectionMove {
  readonly members: readonly SectionMember[];
  readonly movedTo: string | null;
  readonly writes: readonly TaskSectionWrite[];
}

interface SectionMoved extends SectionMove {
  readonly before: TaskSections;
  readonly title: string | null;
}

function sectionStands(sections: TaskSections, sectionId: string): boolean {
  return sections.sections.some((section) => section.id === sectionId);
}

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

export function useSectionDialogs(
  tasks: Pick<TasksControl, "signedIn">,
  surfaceOpen: boolean,
): SectionDialogs {
  const taskSections = useTaskSections();
  const onWriteSections = useSectionWrites();
  const demo = useInDemo();
  const [ask, setAsk] = useState<SectionAsk | undefined>(undefined);
  const [title, setTitle] = useState("");
  const [icon, setIcon] = useState<TaskSectionIcon | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const field = useRef<HTMLInputElement | null>(null);
  const latest = useRef({ taskSections, onWriteSections });
  latest.current = { taskSections, onWriteSections };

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
                  onEnter={blank ? confirm.run : form.submit}
                  onChange={(next) => {
                    setTitle(next);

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
      if (demo) {
        inviteFromDemo();

        return;
      }

      setAsk({ workspaceId, after, moving });
      setTitle("");
      setIcon(undefined);
      setPicking(false);
      confirm.ask();
    },
    askDelete: (section, from) => {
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

export interface SectionEdits {
  readonly inPlace: InPlace | undefined;
  readonly focusing: string | undefined;
  beginCreate: (workspaceId: string, from: HTMLElement | null) => void;
  beginEdit: (sectionId: string, picking: boolean) => void;
  end: (focus?: string) => void;
  focused: () => void;
}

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

function sameIcon(a: TaskSectionIcon | undefined, b: TaskSectionIcon | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;

  if (a.kind === TASK_SECTION_ICON_KIND.EMOJI) {
    return b.kind === TASK_SECTION_ICON_KIND.EMOJI && a.emoji === b.emoji;
  }

  return b.kind === TASK_SECTION_ICON_KIND.GLYPH && a.glyph === b.glyph && a.color === b.color;
}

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

function newSectionAction(onSelect: () => void): MenuAction {
  return { label: NEW_SECTION, icon: <FolderPlusIcon />, onSelect };
}

export const MOVE_TO = "Move to";

export function moveToSectionEntry(
  member: SectionMember,
  workspaceId: string,
  dialogs: Pick<SectionDialogs, "askNew" | "move" | "sections">,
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

interface SectionContext {
  readonly tasks: SidebarTasksControl;
  readonly dialogs: SectionDialogs;
  readonly edits: SectionEdits;
  readonly inSight: boolean;
  readonly folded: (sectionId: string) => boolean;
  readonly onToggle: (sectionId: string) => void;
  readonly runs: SidebarRunsPlace;
  readonly onDropAgent: (agent: ListedAgent, zone: string, at: number) => void;
  readonly onCarried: (carried: boolean) => void;
}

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

function SectionRows({
  drawn,
  context,
  agents,
  folded,
}: {
  drawn: DrawnSection;
  context: SectionContext;
  agents: readonly SectionManager[];
  folded: boolean;
}): React.JSX.Element {
  const tops = useMemo(() => agents.map(({ agent }) => agent), [agents]);
  const order = useMemo(() => drawn.managers.map(({ entry }) => entry), [drawn.managers]);
  const sectionId = drawn.section.id;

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
        folded={folded}
      />
    </ReplayMask>
  );
}

export const LIST_SKELETON = ["72%", "54%", "64%", "46%"] as const;

const SECTION_SKELETON = LIST_SKELETON.slice(0, 1);

export function AgentRowsSkeleton({ widths }: { widths: readonly string[] }): React.JSX.Element {
  return (
    <SkeletonRegion label={loadingWords("your agents")}>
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

function SectionFoot({
  drawn,
  tasks,
}: {
  drawn: DrawnSection;
  tasks: SidebarTasksControl;
}): React.JSX.Element | null {
  const coarse = useCoarsePointer();

  if (drawn.managers.length > 0 || tasks.listFailed || tasks.listKept) return null;

  if (tasks.listStanding === HELD_STANDING.NEVER) {
    return <AgentRowsSkeleton widths={SECTION_SKELETON} />;
  }

  if (coarse) return null;

  return (
    <div className={SIDEBAR_SECTION_SLOT}>
      <NoteLine look={NOTE_LINE_LOOK.INSET}>Drag agents here</NoteLine>
    </div>
  );
}

function SidebarSection({
  drawn,
  context,
  place,
}: {
  drawn: DrawnSection;
  context: SectionContext;
  place: RowPlace;
}): React.JSX.Element {
  const { section } = drawn;
  const { tasks } = context;
  const folded = context.folded(section.id);
  const groups = useContext(SidebarAgentGroupsContext);

  const standing = useMemo(
    () => drawn.managers.filter(({ agent }) => standsUnderFold(agent, groups)),
    [drawn.managers, groups],
  );

  const rowCount = drawn.managers.length;
  const phone = usePhoneRoom();
  const menu = useMenu(tasks.shown && context.inSight);
  const ellipsis = useRef<HTMLButtonElement | null>(null);
  const groupsOfMenu = sectionActionGroups(drawn, context, ellipsis);
  const glyph = sectionGlyph(section.icon);
  const { edits } = context;
  const root = useRef<HTMLDivElement | null>(null);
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

export function SidebarSections({
  sections,
  workspaceId,
  context,
}: {
  sections: readonly DrawnSection[];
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
