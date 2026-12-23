import type { ListedAgent } from "@repo/features/agent-wire";
import {
  TASK_SECTION_BOUNDS,
  TASK_SECTION_ICON_KIND,
  TASK_SECTION_WRITE,
  type TaskSectionIcon,
} from "@repo/features/task-section-wire";
import {
  type DrawnSection,
  placeMemberWrites,
  SECTION_ICON_ACT,
  type SectionManager,
  sectionMoveWrites,
} from "@repo/features/task-sections-model";
import { loadingWords, TERM } from "@repo/features/words";
import { HELD_STANDING } from "@repo/host/held-read";
import {
  BUTTON_SIZE,
  GAP,
  GroupHeader,
  type GroupHeaderEditEnd,
  GroupHeaderEditor,
  type GroupHeaderEditorHandle,
  LAYOUT_ELEMENT,
  MoreButton,
  NOTE_LINE_LOOK,
  NoteLine,
  Skeleton,
  SkeletonRegion,
  Stack,
  TrashIcon,
  useMenu,
} from "@repo/ui";
import { SmilePlusIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { m } from "motion/react";
import { useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useCoarsePointer } from "../coarse-pointer.js";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { usePhoneRoom } from "../stage-room.js";
import { ActionMenu, type MenuEntry } from "./action-menu.js";
import { type RowPlace, useRowMoveKeys, withRowMoves } from "./row-moves.js";
import { createWrite, type SectionDialogs } from "./section-dialogs.js";
import { SectionIconWell, sectionGlyph } from "./section-icon-picker.js";
import { AgentRun, SidebarAgentGroupsContext, standsUnderFold } from "./sidebar-agent-rows.js";
import { SIDEBAR_SECTION_SLOT, sidebarHead } from "./sidebar-fold.js";
import type { SidebarTasksControl } from "./sidebar-open.js";
import type { SidebarRunsPlace } from "./sidebar-run.js";
import { useRowDrag } from "./use-row-drag.js";

export const PINNED_DROP_ZONE = "pinned";

const SECTION_HANDLE = ".ui-group-header-head";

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
  readonly carrying: boolean;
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
  carrying,
}: {
  drawn: DrawnSection;
  tasks: SidebarTasksControl;
  carrying: boolean;
}): React.JSX.Element | null {
  const coarse = useCoarsePointer();

  if (drawn.managers.length > 0 || tasks.listFailed || tasks.listKept) return null;

  if (tasks.listStanding === HELD_STANDING.NEVER) {
    return <AgentRowsSkeleton widths={SECTION_SKELETON} />;
  }

  if (coarse || !carrying) return null;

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

    const iconKept = sameIcon(icon, section.icon);

    if (title === section.title && iconKept) return;
    context.dialogs.write([
      {
        kind: TASK_SECTION_WRITE.EDIT,
        id: section.id,
        title,
        ...(iconKept ? undefined : { icon: icon ?? null }),
      },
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
        <SectionFoot drawn={drawn} tasks={context.tasks} carrying={context.carrying} />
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
    <m.nav layout="position" className="sidebar-group" aria-label="Sections">
      <Stack
        as={LAYOUT_ELEMENT.UL}
        gap={GAP.SECTION}
        className="sidebar-sections"
        onPointerDown={drag}
        {...keys}
      >
        {sections.map((drawn, at) => (
          <m.li layout="position" key={drawn.section.id} className="sidebar-sections-item">
            <SidebarSection
              drawn={drawn}
              context={context}
              place={{ at, count: sections.length, onMove: move }}
            />
          </m.li>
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
    </m.nav>
  );
}
