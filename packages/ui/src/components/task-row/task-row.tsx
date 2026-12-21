import { LIST_COLUMN, TASK_PROPERTY } from "@repo/features/tasks-page-model";
import {
  type ComponentPropsWithRef,
  type CSSProperties,
  createContext,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useId,
  useRef,
  useState,
} from "react";
import { cssCustomProperties } from "../../css.js";
import { FoldChevronIcon } from "../../icons/lucide-glyphs.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { BUTTON_SIZE } from "../button/button.js";
import { CARD_CORNER, CARD_ELEMENT, CARD_PADDING, CARD_SHADOW, Card } from "../card/card.js";
import { CardPress, SELECT_BOX_PLACE } from "../card-press/card-press.js";
import { GLYPH_PLACE_CONTROL } from "../glyph-slot/glyph-slot.js";
import {
  type ListRowDrop,
  type ListRowFold,
  type ListRowNest,
  nestedItem,
  rowDropProps,
} from "../list-row/list-row.js";
import type { ListRowHint } from "../list-row/list-row-hint.js";
import { OneLine } from "../one-line/one-line.js";
import { useRovingKeys } from "../roving-keys/roving-keys.js";
import { type ListRowMenu, useRowMenu } from "../row-menu/row-menu.js";
import type { ListSelection } from "../selection/list-selection.js";
import { SelectionRegion } from "../selection/selection-region.js";
import { Skeleton } from "../skeleton/skeleton.js";
import {
  PlacedItem,
  reachInRun,
  VIRTUAL_ROWS_ANCHOR,
  type VirtualRowPlace,
  VirtualRows,
  type VirtualRowsHandle,
} from "../virtual-rows/virtual-rows.js";

export const TASK_ROW_CELL = {
  RELATION: "relation",
  PRIORITY: TASK_PROPERTY.PRIORITY,
  KEY: TASK_PROPERTY.KEY,
  STATUS: TASK_PROPERTY.STATUS,
  REPOSITORY: TASK_PROPERTY.REPOSITORY,
  WAITING: TASK_PROPERTY.WAITING,
  SUB_TASKS: LIST_COLUMN.SUB_TASKS,
  PULL_REQUESTS: "pullRequests",
  AGENTS: TASK_PROPERTY.AGENTS,
  CREATOR: TASK_PROPERTY.CREATOR,
  ASSIGNEE: TASK_PROPERTY.ASSIGNEE,
  UPDATED: TASK_PROPERTY.UPDATED,
  END: "end",
} as const;

export type TaskRowCell = (typeof TASK_ROW_CELL)[keyof typeof TASK_ROW_CELL];

export const TASK_ROW_EDGES = {
  LIST: "list",
  UNCHOSEN: "unchosen",
  BARE: "bare",
} as const;

export type TaskRowEdges = (typeof TASK_ROW_EDGES)[keyof typeof TASK_ROW_EDGES];

const ListEdges = createContext<TaskRowEdges>(TASK_ROW_EDGES.LIST);

const TASK_ROW_CELL_ORDER: readonly TaskRowCell[] = Object.values(TASK_ROW_CELL);

const LEADING = [
  TASK_ROW_CELL.RELATION,
  TASK_ROW_CELL.PRIORITY,
  TASK_ROW_CELL.KEY,
  TASK_ROW_CELL.STATUS,
] as const satisfies readonly TaskRowCell[];

type LeadingCell = (typeof LEADING)[number];

const TRAILING: readonly TaskRowCell[] = [
  TASK_ROW_CELL.REPOSITORY,
  TASK_ROW_CELL.WAITING,
  TASK_ROW_CELL.SUB_TASKS,
  TASK_ROW_CELL.PULL_REQUESTS,
  TASK_ROW_CELL.AGENTS,
  TASK_ROW_CELL.CREATOR,
  TASK_ROW_CELL.ASSIGNEE,
];

const TRAIL = "trail" as const;

type AfterColumn = typeof TRAIL | typeof TASK_ROW_CELL.UPDATED | typeof TASK_ROW_CELL.END;

const MORE_COLUMN = "var(--ui-space-24)";

export const RELATED_TASK_CELLS: readonly TaskRowCell[] = [
  TASK_ROW_CELL.RELATION,
  TASK_ROW_CELL.STATUS,
  TASK_ROW_CELL.SUB_TASKS,
  TASK_ROW_CELL.PULL_REQUESTS,
  TASK_ROW_CELL.AGENTS,
  TASK_ROW_CELL.ASSIGNEE,
  TASK_ROW_CELL.UPDATED,
];

const CELL =
  "ui-task-row-cell flex items-center gap-icon-gap-compact text-caption text-muted-foreground tabular-nums whitespace-nowrap";

const CELL_LEAST = { REST: "min-w-0", UNDER_MORE: "min-w-ui-24" } as const;

const UPDATED_CHARS = 8;

const RELATION_CHIP_MARKS =
  "min(var(--ui-task-row-relation-chars, 0), 1) * (2 * var(--ui-space-8) + 2 * (var(--ui-space-12) + var(--ui-icon-gap-compact)) + 1ch)";

const KEY_FIT: CSSProperties = {
  fontFamily: "var(--ui-font-mono)",
  minWidth: "calc(var(--ui-task-row-key-chars, 0) * 1ch)",
};

const RELATION_FIT: CSSProperties = {
  minWidth: `calc(var(--ui-task-row-relation-chars, 0) * 1ch + ${RELATION_CHIP_MARKS})`,
};

const CELL_FIT: Partial<Record<TaskRowCell, CSSProperties>> = {
  [TASK_ROW_CELL.KEY]: KEY_FIT,
  [TASK_ROW_CELL.RELATION]: RELATION_FIT,
  [TASK_ROW_CELL.UPDATED]: { minWidth: `${UPDATED_CHARS}ch` },
};

const LISTED_FIT: Partial<Record<TaskRowCell, CSSProperties>> = {
  [TASK_ROW_CELL.KEY]: KEY_FIT,
  [TASK_ROW_CELL.RELATION]: RELATION_FIT,
  [TASK_ROW_CELL.UPDATED]: { minWidth: "calc(var(--ui-task-row-updated-chars, 0) * 1ch)" },
};

const OVER_WHERE_FILLED =
  "pointer-events-none not-empty:pointer-events-auto not-empty:relative not-empty:z-1";

const OVER_ITS_CONTROLS =
  "pointer-events-none relative z-1 [&_a]:pointer-events-auto [&_button]:pointer-events-auto";

const STATUS_NEST = "start-task-row-nest";

const CELL_PRESS = {
  [TASK_ROW_CELL.RELATION]: OVER_WHERE_FILLED,
  [TASK_ROW_CELL.PRIORITY]: "pointer-events-auto relative z-1",
  [TASK_ROW_CELL.KEY]: "pointer-events-none",
  [TASK_ROW_CELL.STATUS]: `pointer-events-auto relative z-1 ${STATUS_NEST}`,
  [TASK_ROW_CELL.REPOSITORY]: "pointer-events-none",
  [TASK_ROW_CELL.WAITING]: "pointer-events-none",
  [TASK_ROW_CELL.SUB_TASKS]: "pointer-events-none",
  [TASK_ROW_CELL.PULL_REQUESTS]: OVER_ITS_CONTROLS,
  [TASK_ROW_CELL.AGENTS]: "pointer-events-none",
  [TASK_ROW_CELL.CREATOR]: "pointer-events-none",
  [TASK_ROW_CELL.ASSIGNEE]: OVER_WHERE_FILLED,
  [TASK_ROW_CELL.UPDATED]: "pointer-events-none",
  [TASK_ROW_CELL.END]: OVER_ITS_CONTROLS,
} as const satisfies Record<TaskRowCell, string>;

const COLUMN_ORDER = {
  [TASK_ROW_CELL.RELATION]: "order-0",
  [TASK_ROW_CELL.PRIORITY]: "order-1",
  [TASK_ROW_CELL.KEY]: "order-2",
  [TASK_ROW_CELL.STATUS]: "order-3",
  [TRAIL]: "order-5 justify-end",
  [TASK_ROW_CELL.UPDATED]: "order-6 justify-end",
  [TASK_ROW_CELL.END]: "order-7",
} as const satisfies Record<LeadingCell | AfterColumn, string>;

const AFTER = "ui-task-row-after";

const TRAIL_PART = "ui-task-row-part flex min-w-0 items-center gap-icon-gap-compact empty:hidden";

const REPOSITORY_MOST: CSSProperties = { maxWidth: "22ch" };

const MORE = "ui-task-row-more z-1 flex items-center";

const ROW_BOX =
  "ui-task-row relative col-span-full grid min-h-tasks-list-row items-center rounded-control py-ui-2 text-foreground [transition:transform_var(--ui-duration-fast)_var(--ui-spring-fast),--ui-task-row-hover_var(--ui-duration-hover)_var(--ui-motion-exit),opacity_var(--ui-duration-quick)_var(--ui-motion-exit)] data-[menu-open=true]:shadow-menu-open-edge data-[current=true]:bg-fill-current data-[current=true]:data-[menu-open=true]:bg-muted";

const ROW_FRAME = `${ROW_BOX} grid-cols-subgrid`;

const PLACED_FRAME = `${ROW_BOX} grid-cols-tasks-list gap-x-block-gap`;

const ROW = {
  [TASK_ROW_EDGES.LIST]: `${ROW_FRAME} px-row-inset ps-select-gutter`,
  [TASK_ROW_EDGES.UNCHOSEN]: `${ROW_FRAME} px-row-inset`,
  [TASK_ROW_EDGES.BARE]: `${ROW_FRAME} px-row-inset`,
} as const satisfies Record<TaskRowEdges, string>;

const PLACED_ROW = {
  [TASK_ROW_EDGES.LIST]: `${PLACED_FRAME} px-row-inset ps-select-gutter`,
  [TASK_ROW_EDGES.UNCHOSEN]: `${PLACED_FRAME} px-row-inset`,
  [TASK_ROW_EDGES.BARE]: `${PLACED_FRAME} px-row-inset`,
} as const satisfies Record<TaskRowEdges, string>;

const DRAFT_ROW = {
  [TASK_ROW_EDGES.LIST]: `${ROW_FRAME} px-task-row-draft ps-task-row-draft-gutter ui-task-row-draft`,
  [TASK_ROW_EDGES.UNCHOSEN]: `${ROW_FRAME} px-task-row-draft ui-task-row-draft`,
  [TASK_ROW_EDGES.BARE]: `${ROW_FRAME} px-task-row-draft ui-task-row-draft`,
} as const satisfies Record<TaskRowEdges, string>;

const NAME_CELL =
  "ui-task-row-cell pointer-events-auto order-4 flex min-w-0 flex-col items-stretch gap-0 text-label tabular-nums whitespace-nowrap";

const NAME_INK = { REST: "text-foreground", SETTLED: "text-muted-foreground" } as const;

const NESTED = "ps-task-row-nest";

const PRESS = "ui-task-row-press flex min-w-0 items-center";

const NAME_WEIGHT = { REST: "font-ui-medium", UNREAD: "font-emphasis" } as const;

const FLAG = "ui-task-row-flag inline-flex flex-none items-center empty:hidden";

const NOTE = "ui-task-row-note text-caption text-danger";

const FOLDS = "ui-task-row-folds flex min-w-0 items-center";

const FOLD_BASE =
  "ui-task-row-fold z-1 grid cursor-press place-items-center rounded-control border-0 bg-transparent p-0 text-muted-foreground";

const FOLD = `${FOLD_BASE} relative me-icon-gap min-h-control-icon min-w-control-icon flex-none`;

const FOLD_OVER_STATUS = `${FOLD_BASE} ui-task-row-fold-over absolute inset-0`;

const STATUS_MARK = "ui-task-row-status inline-flex items-center";

const ROWS =
  "ui-task-rows m-0 grid list-none grid-cols-tasks-list content-start gap-x-block-gap gap-y-0 p-0";

const FOLD_KEY_OPENS: ReadonlyMap<string, boolean> = new Map([
  ["ArrowRight", true],
  ["ArrowLeft", false],
]);

function leads(cell: TaskRowCell): cell is LeadingCell {
  return LEADING.some((each) => each === cell);
}

function inOrder(cells: readonly TaskRowCell[]): readonly TaskRowCell[] {
  return TASK_ROW_CELL_ORDER.filter((cell) => cells.includes(cell));
}

function afterColumns(cells: readonly TaskRowCell[]): readonly AfterColumn[] {
  const drawn = inOrder(cells);

  const trails =
    !drawn.includes(TASK_ROW_CELL.END) ||
    drawn.some((cell) => !leads(cell) && cell !== TASK_ROW_CELL.END);

  const columns: AfterColumn[] = trails ? [TRAIL] : [];

  if (drawn.includes(TASK_ROW_CELL.UPDATED)) columns.push(TASK_ROW_CELL.UPDATED);

  if (drawn.includes(TASK_ROW_CELL.END)) columns.push(TASK_ROW_CELL.END);

  return columns;
}

function columnUnderMore(cells: readonly TaskRowCell[]): AfterColumn | undefined {
  const last = afterColumns(cells).at(-1);

  return last === TASK_ROW_CELL.UPDATED ? last : undefined;
}

function RowCell({
  column,
  press,
  underMore,
  placed,
  children,
}: {
  column: LeadingCell | AfterColumn;
  press: string;
  underMore: AfterColumn | undefined;
  placed: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const leading = column !== TRAIL && leads(column);
  const fit = column === TRAIL ? undefined : (placed ? CELL_FIT : LISTED_FIT)[column];

  return (
    <span
      style={fit}
      className={`${CELL} ${column === underMore ? CELL_LEAST.UNDER_MORE : CELL_LEAST.REST} ${press} ${COLUMN_ORDER[column]}${leading ? "" : ` ${AFTER}`}`}
      data-cell={column}
      data-under-more={column === underMore ? "true" : undefined}
    >
      {children}
    </span>
  );
}

function RowCells({
  cells,
  content,
  flag,
  underMore,
  placed = false,
  trail = true,
  statusFold,
}: {
  cells: readonly TaskRowCell[];
  content: Partial<Record<TaskRowCell, ReactNode>>;
  flag?: ReactNode;
  underMore: AfterColumn | undefined;
  placed?: boolean;
  trail?: boolean;
  statusFold?: ReactNode;
}): React.JSX.Element {
  const drawn = inOrder(cells);

  return (
    <>
      {drawn.filter(leads).map((cell) => (
        <RowCell
          key={cell}
          column={cell}
          press={CELL_PRESS[cell]}
          underMore={underMore}
          placed={placed}
        >
          {cell === TASK_ROW_CELL.STATUS && statusFold !== undefined ? (
            <>
              <span className={STATUS_MARK}>{content[cell]}</span>
              {statusFold}
            </>
          ) : (
            content[cell]
          )}
        </RowCell>
      ))}
      {afterColumns(cells).map((column) =>
        column === TRAIL && !trail ? null : column === TRAIL ? (
          <RowCell
            key={column}
            column={column}
            press="pointer-events-none"
            underMore={underMore}
            placed={placed}
          >
            <span className={FLAG}>{flag}</span>
            {drawn
              .filter((cell) => TRAILING.includes(cell))
              .map((cell) => (
                <span
                  key={cell}
                  className={`${TRAIL_PART} ${CELL_PRESS[cell]}`}
                  style={cell === TASK_ROW_CELL.REPOSITORY ? REPOSITORY_MOST : undefined}
                  data-cell={cell}
                >
                  {content[cell]}
                </span>
              ))}
          </RowCell>
        ) : (
          <RowCell
            key={column}
            column={column}
            press={CELL_PRESS[column]}
            underMore={underMore}
            placed={placed}
          >
            {content[column]}
          </RowCell>
        ),
      )}
    </>
  );
}

function RowItem({
  edges,
  placed = false,
  motion,
  ...item
}: Omit<ComponentPropsWithRef<"li">, "className"> & {
  edges: TaskRowEdges;
  placed?: boolean;
  motion?: VirtualRowPlace["motion"];
}): React.JSX.Element {
  return (
    <PlacedItem {...item} motion={motion} className={placed ? PLACED_ROW[edges] : ROW[edges]} />
  );
}

function rowStyle(depth: number, place: VirtualRowPlace | undefined): CSSProperties | undefined {
  if (depth === 0) return place?.style;

  return { ...place?.style, ...cssCustomProperties({ "--ui-list-row-depth": depth }) };
}

function NameCell({
  settled = false,
  depth = 0,
  overTrail = false,
  children,
}: {
  settled?: boolean | undefined;
  depth?: number | undefined;
  overTrail?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span
      className={[
        NAME_CELL,
        settled ? NAME_INK.SETTLED : NAME_INK.REST,
        ...(depth === 0 ? [] : [NESTED]),
        ...(overTrail ? ["col-span-2"] : []),
      ].join(" ")}
      data-cell="name"
    >
      {children}
    </span>
  );
}

export interface TaskRowWords {
  readonly key?: string | undefined;
  readonly relation?: string | undefined;
}

function mostChars(words: Iterable<string | undefined>): number {
  let most = 0;

  for (const each of words) most = Math.max(most, each?.length ?? 0);

  return most;
}

export function taskRowFit(rows: readonly TaskRowWords[]): CSSProperties {
  return cssCustomProperties({
    "--ui-task-row-key-chars": mostChars(rows.map((row) => row.key)),
    "--ui-task-row-relation-chars": mostChars(rows.map((row) => row.relation)),
    "--ui-task-row-updated-chars": UPDATED_CHARS,
  });
}

export function taskRowColumns(cells: readonly TaskRowCell[], more = true): string {
  const before = inOrder(cells)
    .filter(leads)
    .map(() => "auto");

  const after = afterColumns(cells).map(() => "auto");
  const moreColumn = more && columnUnderMore(cells) === undefined ? [MORE_COLUMN] : [];

  return [...before, "minmax(0, 1fr)", ...after, ...moreColumn].join(" ");
}

const GLYPH = `ui-task-row-glyph inline-flex size-chip-compact flex-none items-center justify-center ${GLYPH_PLACE_CONTROL}`;

export function TaskRowGlyph({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className={GLYPH}>{children}</span>;
}

export function TaskRow({
  taskId,
  name,
  said,
  flag,
  cells,
  content,
  editor,
  note,
  menu,
  more = true,
  edges: askedEdges,
  choosable = true,
  disabled = false,
  onOpen,
  onOpenInTab,
  pressRef,
  depth = 0,
  nest,
  fold,
  settled = false,
  current = false,
  unread = false,
  hint,
  place,
  placeKey,
  drop,
  children,
}: {
  taskId: string;
  name: string;
  said?: ReactNode;
  flag?: ReactNode;
  cells: readonly TaskRowCell[];
  content: Partial<Record<TaskRowCell, ReactNode>>;
  editor?: ReactNode;
  note?: ReactNode;
  menu?: ListRowMenu | undefined;
  more?: boolean | undefined;
  edges?: TaskRowEdges | undefined;
  choosable?: boolean | undefined;
  disabled?: boolean | undefined;
  onOpen: () => void;
  onOpenInTab?: (() => void) | undefined;
  pressRef?: RefObject<HTMLButtonElement | null> | undefined;
  depth?: number | undefined;
  nest?: ListRowNest | undefined;
  fold?: ListRowFold | undefined;
  settled?: boolean | undefined;
  current?: boolean | undefined;
  unread?: boolean | undefined;
  hint?: { readonly Hint: ListRowHint; readonly label: string } | undefined;
  place?: VirtualRowPlace | undefined;
  placeKey?: string | undefined;
  drop?: ListRowDrop | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  const listEdges = useContext(ListEdges);
  const edges = askedEdges ?? listEdges;
  const own = useRef<HTMLButtonElement | null>(null);
  const press = pressRef ?? own;
  const nameId = useId();
  const [foldHeld, setFoldHeld] = useState(false);
  const item = useRef<HTMLLIElement | null>(null);
  const { ref: placeRef, ...placed } = place ?? {};

  const itemRef = useCallback(
    (element: HTMLLIElement | null) => {
      item.current = element;
      placeRef?.(element);
    },
    [placeRef],
  );

  const bare = edges === TASK_ROW_EDGES.BARE;
  const drawsMore = (more && !bare) || editor !== undefined;
  const rowMenu = useRowMenu(menu, { disabled, opener: press, more: drawsMore });
  const underMore = drawsMore ? columnUnderMore(cells) : undefined;

  const foldKeys = (event: KeyboardEvent<HTMLElement>) => {
    if (fold === undefined) return;
    const asked = FOLD_KEY_OPENS.get(event.key);

    if (asked === undefined || asked === fold.open) return;
    event.preventDefault();
    fold.onOpenChange(asked);
  };

  const overStatus = fold !== undefined && cells.includes(TASK_ROW_CELL.STATUS);

  const chevron =
    fold === undefined ? null : (
      <button
        type="button"
        className={overStatus ? FOLD_OVER_STATUS : FOLD}
        aria-label={fold.label}
        aria-expanded={fold.open}
        onClick={() => fold.onOpenChange(!fold.open)}
        onFocus={(event) => setFoldHeld(event.currentTarget.matches(":focus-visible"))}
        onBlur={() => setFoldHeld(false)}
      >
        <span className="ui-disclosure-turn" data-open={fold.open}>
          <FoldChevronIcon />
        </span>
      </button>
    );

  const pressed = (
    <CardPress
      ref={press}
      disabled={disabled}
      selectKey={choosable ? taskId : undefined}
      selectBox={edges === TASK_ROW_EDGES.LIST ? SELECT_BOX_PLACE.GUTTER : undefined}
      roving
      onKeyDown={fold === undefined ? undefined : foldKeys}
      onPress={() => {
        rowMenu.close(false);
        onOpen();
      }}
      onOpenInTab={onOpenInTab}
    >
      <span id={nameId} className={`${PRESS} ${unread ? NAME_WEIGHT.UNREAD : NAME_WEIGHT.REST}`}>
        <OneLine words={name}>
          <ReplayPrivate>{name}</ReplayPrivate>
        </OneLine>
        {said}
      </span>
    </CardPress>
  );

  const named = (
    <>
      {editor !== undefined ? (
        <span className={`${PRESS} ${unread ? NAME_WEIGHT.UNREAD : NAME_WEIGHT.REST}`}>
          {editor}
        </span>
      ) : hint === undefined ? (
        pressed
      ) : (
        <hint.Hint label={hint.label} row={item}>
          {pressed}
        </hint.Hint>
      )}
      {note === undefined ? null : <span className={NOTE}>{note}</span>}
    </>
  );

  return (
    <RowItem
      ref={itemRef}
      {...placed}
      edges={edges}
      placed={place !== undefined}
      data-task-id={taskId}
      data-place-key={placeKey}
      {...rowMenu.props}
      data-editing={editor === undefined ? undefined : "true"}
      data-depth={depth === 0 ? undefined : depth}
      style={rowStyle(depth, place)}
      {...nestedItem(depth, nest)}
      data-fold-held={foldHeld ? "true" : undefined}
      data-settled={settled ? "true" : undefined}
      data-unread={unread ? "true" : undefined}
      data-current={current ? "true" : undefined}
      aria-current={current ? "true" : undefined}
      {...rowDropProps(drop)}
    >
      <NameCell settled={settled} depth={depth}>
        {fold === undefined || overStatus ? (
          named
        ) : (
          <span className={FOLDS}>
            {chevron}
            <span className="flex min-w-0 flex-1 flex-col items-stretch">{named}</span>
          </span>
        )}
      </NameCell>
      <RowCells
        cells={cells}
        content={content}
        flag={flag}
        underMore={underMore}
        placed={place !== undefined}
        statusFold={overStatus ? chevron : undefined}
      />
      <span className={MORE} data-cell="more">
        {rowMenu.more({ size: BUTTON_SIZE.COMPACT, describedBy: nameId })}
      </span>
      {rowMenu.popup}
      {children}
    </RowItem>
  );
}

export function TaskRowLine({
  cells,
  content,
  depth,
  aside,
  children,
}: {
  cells: readonly TaskRowCell[];
  content: Partial<Record<LeadingCell | typeof TASK_ROW_CELL.UPDATED, ReactNode>>;
  depth: number;
  aside?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <RowItem
      edges={useContext(ListEdges)}
      data-line="true"
      data-depth={depth}
      style={rowStyle(depth, undefined)}
      {...nestedItem(depth, undefined)}
    >
      <NameCell settled depth={depth} overTrail>
        <span className="flex min-w-0 items-center gap-block-gap">
          <span className={`${PRESS} flex-1 ${NAME_WEIGHT.REST}`}>{children}</span>
          <span className="flex flex-none items-center gap-icon-gap-compact text-caption empty:hidden">
            {aside}
          </span>
        </span>
      </NameCell>
      <RowCells cells={cells} content={content} underMore={undefined} trail={false} />
    </RowItem>
  );
}

export function TaskRowSkeleton({
  cells,
  name,
  content,
  edges,
}: {
  cells: readonly TaskRowCell[];
  name: string;
  content: Partial<Record<TaskRowCell, ReactNode>>;
  edges?: TaskRowEdges | undefined;
}): React.JSX.Element {
  const listEdges = useContext(ListEdges);

  return (
    <RowItem edges={edges ?? listEdges}>
      <NameCell>
        <Skeleton width={name} />
      </NameCell>
      <RowCells cells={cells} content={content} underMore={undefined} />
    </RowItem>
  );
}

export function TaskRowDraft({
  cells,
  content,
  name,
  note,
  drafting,
  pending,
  placed = false,
  edges = TASK_ROW_EDGES.UNCHOSEN,
}: {
  cells: readonly TaskRowCell[];
  content: Partial<Record<TaskRowCell, ReactNode>>;
  name: ReactNode;
  note?: ReactNode;
  drafting: boolean;
  pending: boolean;
  placed?: boolean | undefined;
  edges?: TaskRowEdges | undefined;
}): React.JSX.Element {
  return (
    <Card
      as={CARD_ELEMENT.LI}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.NONE}
      shadow={CARD_SHADOW.SOFT}
      className={DRAFT_ROW[edges]}
      data-quick-add={drafting ? "" : undefined}
      data-pending={pending ? "true" : undefined}
    >
      <NameCell>
        {note === undefined ? (
          <span className={`${PRESS} ${NAME_WEIGHT.REST}`}>
            <ReplayPrivate>{name}</ReplayPrivate>
          </span>
        ) : (
          <span className={NOTE}>{note}</span>
        )}
      </NameCell>
      <RowCells cells={cells} content={content} underMore={undefined} placed={placed} />
    </Card>
  );
}

export function TaskRows({
  id,
  label,
  cells = RELATED_TASK_CELLS,
  more = true,
  edges = TASK_ROW_EDGES.LIST,
  selection,
  joinsWalk = false,
  fit,
  children,
}: {
  id?: string | undefined;
  label: string;
  cells?: readonly TaskRowCell[] | undefined;
  more?: boolean | undefined;
  edges?: TaskRowEdges | undefined;
  selection?: ListSelection | undefined;
  joinsWalk?: boolean | undefined;
  fit?: CSSProperties | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const made = useId();
  const roving = useRovingKeys<HTMLUListElement>();

  const rows = (
    <ul
      {...(joinsWalk ? {} : roving)}
      className={ROWS}
      aria-label={label}
      style={{
        ...fit,
        ...cssCustomProperties({
          "--tasks-list-columns": taskRowColumns(cells, more && edges !== TASK_ROW_EDGES.BARE),
        }),
      }}
    >
      <ListEdges value={edges}>{children}</ListEdges>
    </ul>
  );

  return selection === undefined || edges !== TASK_ROW_EDGES.LIST ? (
    rows
  ) : (
    <SelectionRegion id={id ?? made} selection={selection}>
      {rows}
    </SelectionRegion>
  );
}

const ROW_ESTIMATE_PX = 36;

export function VirtualTaskRows({
  id,
  label,
  cells = RELATED_TASK_CELLS,
  more = true,
  edges = TASK_ROW_EDGES.LIST,
  selection,
  scroller,
  shiftedBy,
  keys,
  overscan,
  fit,
  after,
  children,
}: {
  id?: string | undefined;
  label: string;
  cells?: readonly TaskRowCell[] | undefined;
  more?: boolean | undefined;
  edges?: TaskRowEdges | undefined;
  selection?: ListSelection | undefined;
  after?: { readonly label: string; readonly lines: ReactNode } | undefined;
  scroller: RefObject<HTMLElement | null>;
  shiftedBy?: RefObject<HTMLElement | null> | undefined;
  keys: readonly string[];
  overscan?: number | undefined;
  fit: CSSProperties;
  children: (index: number, place: VirtualRowPlace) => ReactNode;
}): React.JSX.Element {
  const made = useId();
  const run = useRef<VirtualRowsHandle>(null);
  const roving = useRovingKeys<HTMLDivElement>({ reach: reachInRun(run) });

  const rows = (
    <div
      {...roving}
      style={{
        ...fit,
        ...cssCustomProperties({
          "--tasks-list-columns": taskRowColumns(cells, more && edges !== TASK_ROW_EDGES.BARE),
        }),
      }}
    >
      <ListEdges value={edges}>
        <VirtualRows
          scroller={scroller}
          shiftedBy={shiftedBy}
          keys={keys}
          estimate={ROW_ESTIMATE_PX}
          overscan={overscan}
          anchor={VIRTUAL_ROWS_ANCHOR.START}
          listItems
          holdsFocus
          className="ui-task-rows"
          aria-label={label}
          handle={run}
        >
          {children}
        </VirtualRows>
      </ListEdges>
      {after === undefined ? null : (
        <ul className={ROWS} aria-label={after.label}>
          {after.lines}
        </ul>
      )}
    </div>
  );

  return selection === undefined || edges !== TASK_ROW_EDGES.LIST ? (
    rows
  ) : (
    <SelectionRegion
      id={id ?? made}
      selection={selection}
      order={[keys]}
      bringIn={(key, then) => run.current?.bringIn(key, then) ?? false}
    >
      {rows}
    </SelectionRegion>
  );
}
