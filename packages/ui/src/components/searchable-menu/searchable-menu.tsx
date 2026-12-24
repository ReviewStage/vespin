import { rankedBySearch, type SearchSubject, searchHit } from "@repo/features/search-score";
import { APP_SHORTCUTS, type KeyedCommand } from "@repo/settings/shortcuts";
import { Predicate } from "effect";
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { ReplayPrivate, ReplayWords } from "../../session-replay-marks.js";
import {
  AnchoredPopover,
  POPOVER_BOUNDS,
  POPOVER_WIDTH,
  type PopoverAlign,
  type PopoverBounds,
  type PopoverSide,
  type PopoverWidth,
  roomAround,
} from "../anchored-popover/anchored-popover.js";
import { clipsAround } from "../anchored-popover/clip-room.js";
import { BackButton, NO_BACK_KEY } from "../back-button/back-button.js";
import {
  COMBOBOX_LEAD,
  COMBOBOX_LOOK,
  type ComboboxGroup,
  ComboboxList,
  type ComboboxOption,
  comboboxOptionId,
} from "../combobox/combobox.js";
import { type ComboboxKey, useComboboxField } from "../combobox/use-combobox-field.js";
import { GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { LIST_DENSITY, List, ListRow } from "../list-row/list-row.js";
import { MENU_ITEM_MARK, MenuItem } from "../menu/menu.js";
import { inNarrowRoom, MenuSheetFrame, type SheetBack } from "../menu/menu-sheet.js";
import { MENU_SURFACE_INSET, MenuSurface } from "../menu/menu-surface.js";
import { useSubmenuAim } from "../menu/submenu-aim.js";
import { moreLabel } from "../more-button/more-button.js";
import { SEARCH_FIELD_LOOK, SearchField } from "../search-field/search-field.js";
import { SearchMatch } from "../search-match/search-match.js";
import { Shortcut } from "../shortcut/shortcut.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { RowHint, RowHintOptions, Tooltip } from "../tooltip/hint.js";
import { type MenuTray, TRAY, TRAY_CARD, TrayChips, TrayHead, TrayHints } from "./menu-tray.js";

export const SEARCHABLE_MENU_LAYER = {
  ANCHORED: "anchored",
  EMBEDDED: "embedded",
} as const;

export type SearchableMenuLayer =
  (typeof SEARCHABLE_MENU_LAYER)[keyof typeof SEARCHABLE_MENU_LAYER];

type SearchableMenuPlace =
  | {
      layer?: typeof SEARCHABLE_MENU_LAYER.ANCHORED | undefined;
      align: PopoverAlign;
      side?: PopoverSide | undefined;
      bounds?: PopoverBounds | undefined;
      width?: PopoverWidth | undefined;
    }
  | { layer: typeof SEARCHABLE_MENU_LAYER.EMBEDDED };

export const MENU_ROW_WHY = {
  WORDS: "words",
  MARK: "mark",
} as const;

export type MenuRowWhy = (typeof MENU_ROW_WHY)[keyof typeof MENU_ROW_WHY];

export interface MenuRow {
  id: string;
  label: string;
  icon?: React.ReactNode;
  faces?: React.ReactNode;
  before?: React.ReactNode;
  terms?: readonly string[];
  detail?: React.ReactNode;
  detailUnder?: boolean | undefined;
  section?: string | undefined;
  command?: KeyedCommand | undefined;
  disabled?: string | undefined;
  why?: MenuRowWhy | undefined;
  searchOnly?: boolean | undefined;
  submenu?: Submenu | undefined;
  folded?: boolean | undefined;
  tally?: number | undefined;
  actions?: RowActions | undefined;
  card?: React.ReactNode;
  end?: React.ReactNode;
  replayMasked?: boolean | undefined;
}

interface Section<Row extends MenuRow> {
  heading: string | undefined;
  rows: { row: Row; index: number }[];
}

interface Submenu {
  label: string;
  heading?: string | undefined;
  rows: readonly MenuRow[];
  value: string | undefined;
  onPick: (id: string) => void;
  note?: string | undefined;
  stays?: boolean | undefined;
  width?: SubmenuWidth | undefined;
}

export const SUBMENU_WIDTH = {
  REGULAR: "regular",
  WIDE: "wide",
} as const;

export type SubmenuWidth = (typeof SUBMENU_WIDTH)[keyof typeof SUBMENU_WIDTH];

export interface RowActions {
  thing: string;
  rows: readonly MenuRow[];
  onPick: (id: string) => void;
}

function actionsSubmenu(actions: RowActions): Submenu {
  return {
    label: moreLabel(actions.thing),
    rows: actions.rows,
    value: undefined,
    onPick: actions.onPick,
  };
}

function besideOf(row: MenuRow | undefined): Submenu | undefined {
  if (row?.submenu !== undefined) return row.submenu;

  return row?.actions === undefined ? undefined : actionsSubmenu(row.actions);
}

export interface FootRow {
  id: string;
  label: string;
  icon?: React.JSX.Element;
  detail?: string | undefined;
  tag?: React.ReactNode;
  onPress?: () => void;
  submenu?: Submenu;
  toggle?: { on: boolean; onToggle: () => void };
  disabled?: string | undefined;
}

export interface MenuHead {
  words: string;
  back?: SheetBack | undefined;
}

export interface MenuLastLine {
  words: React.ReactNode;
  glyph?: React.ReactNode;
  masked?: boolean | undefined;
  end?: React.ReactNode;
  below?: React.ReactNode;
}

const SUBMENU_SIDE = {
  RIGHT: "right",
  LEFT: "left",
} as const;

type SubmenuSide = (typeof SUBMENU_SIDE)[keyof typeof SUBMENU_SIDE];

const SUBMENU_STAND = {
  DOWN: "down",
  UP: "up",
} as const;

type SubmenuStand = (typeof SUBMENU_STAND)[keyof typeof SUBMENU_STAND];

interface SubmenuPlace {
  side: SubmenuSide;
  shift: number;
  stand: SubmenuStand;
}

const SUBMENU_FIRST_PLACE: SubmenuPlace = {
  side: SUBMENU_SIDE.RIGHT,
  shift: 0,
  stand: SUBMENU_STAND.DOWN,
};

interface SheetPage {
  readonly pinned: boolean;
  readonly id: string;
}

type RowAt =
  | {
      readonly pinned: false;
      readonly row: MenuRow | undefined;
      readonly footIndex: undefined;
    }
  | {
      readonly pinned: true;
      readonly row: FootRow | undefined;
      readonly footIndex: number;
    };

const SUBMENU_GAP = 9;

const MENU =
  "ui-searchable-menu relative [.ui-anchored-popover>&]:max-h-popover-room [.ui-rect-float>&]:max-h-popover-room";

const FOOT = "ui-searchable-menu-foot block flex-none border-t border-border p-menu-inset";

const NOTE =
  "ui-searchable-menu-note mx-menu-inset px-row-inset pt-ui-4 pb-0 [.ui-searchable-menu-submenu>&]:pb-row-inset";

const LEAD =
  "ui-searchable-menu-lead flex flex-none flex-col gap-block-gap border-b border-border p-card-inset-snug text-caption";

const LAST_LINE =
  "ui-searchable-menu-last-line block flex-none border-t border-border p-menu-inset";

const LAST_LINE_BODY =
  "ui-searchable-menu-last-line-body flex items-center justify-between gap-ui-8 px-row-inset";

const LAST_LINE_END = "ui-searchable-menu-last-line-end flex-none whitespace-nowrap";

const LAST_LINE_BELOW = "ui-searchable-menu-last-line-below px-row-inset pt-ui-6 pb-ui-4";

const LAST_LINE_WORDS =
  "ui-searchable-menu-last-line-words flex min-w-0 items-center gap-icon-gap text-muted-foreground";

const HEAD =
  "ui-searchable-menu-head flex min-h-control flex-none items-center gap-icon-gap border-b border-border px-row-inset has-[.ui-folding-button]:pl-menu-inset [--ui-fold:folded]";

const HEADING = "ui-searchable-menu-heading px-row-inset pt-ui-8 pb-ui-4";

const SUBMENU =
  "ui-searchable-menu-submenu absolute top-0 left-submenu-reach z-1 w-submenu data-[wide]:w-submenu-wide data-[hinted]:w-submenu-hinted data-[side=left]:right-submenu-reach data-[side=left]:left-auto data-[stand=up]:top-auto data-[stand=up]:bottom-0";

const BRANCH = "ui-searchable-menu-branch relative";

const ROW_BRANCH =
  "ui-searchable-menu-branch ui-searchable-menu-row-branch pointer-events-none absolute right-0 left-0 [&>*]:pointer-events-auto";

function sectionsOf<Row extends MenuRow>(rows: readonly Row[]): Section<Row>[] {
  const sections: Section<Row>[] = [];
  rows.forEach((row, index) => {
    const last = sections.at(-1);

    if (last !== undefined && last.heading === row.section) last.rows.push({ row, index });
    else sections.push({ heading: row.section, rows: [{ row, index }] });
  });

  return sections;
}

export function firstOpen(rows: readonly MenuRow[]): number {
  return rows.findIndex((row) => row.disabled === undefined);
}

function rowSubject(row: MenuRow): SearchSubject {
  return {
    label: row.label,
    keywords: [
      ...(row.terms ?? []),
      ...(row.section === undefined ? [] : [row.section]),
      ...(row.submenu?.rows.map((each) => each.label) ?? []),
    ],
  };
}

export function matchingRows<Row extends MenuRow>(
  rows: readonly Row[],
  query: string,
): readonly Row[] {
  return rankedBySearch(rows, query, rowSubject);
}

function markedLabel(row: MenuRow, query: string): React.ReactNode {
  const ranges = searchHit(rowSubject(row), query)?.label ?? [];

  if (ranges.length === 0) return row.label;
  const parts: React.ReactNode[] = [];
  let from = 0;

  for (const range of ranges) {
    if (range.start > from) parts.push(row.label.slice(from, range.start));
    parts.push(
      <SearchMatch key={range.start}>{row.label.slice(range.start, range.end)}</SearchMatch>,
    );
    from = range.end;
  }

  if (from < row.label.length) parts.push(row.label.slice(from));

  return parts;
}

const NOWHERE = -1;

const LIT_BY_POINTER =
  '[role="option"]:not([aria-disabled="true"]), [data-steered]:not([aria-disabled="true"])';

function highlightOver(input: {
  moved: number | undefined;
  chosen: number;
  first: number;
  count: number;
  blocked: (index: number) => boolean;
}): number {
  const moved = input.moved === undefined ? undefined : Math.min(input.moved, input.count - 1);

  if (moved !== undefined && !input.blocked(moved)) return moved;

  if (input.chosen >= 0) return input.chosen;

  return input.first;
}

function ledLabel(row: MenuRow, label: React.ReactNode): React.ReactNode {
  if (row.before === undefined || row.before === null) return label;

  return (
    <span className="ui-searchable-menu-led inline-flex min-w-0 items-center gap-icon-gap">
      {row.before}
      <span className="min-w-0">{label}</span>
    </span>
  );
}

function rowHint(row: MenuRow): React.ReactNode {
  const why = row.why === MENU_ROW_WHY.MARK ? undefined : row.disabled;

  const said =
    why ??
    (row.command === undefined ? undefined : <Shortcut chord={APP_SHORTCUTS[row.command].chord} />);

  if (row.end === undefined || row.end === null) return said;

  return (
    <>
      {said}
      {row.end}
    </>
  );
}

export function menuOptionGroups(
  rows: readonly MenuRow[],
  value: string | undefined,
  checked: ReadonlySet<string> | undefined,
  checkboxes: boolean,
  query: string,
  unmasked: boolean,
  more: { expanded: number | undefined; onPress: (index: number) => void },
): ComboboxGroup[] {
  return sectionsOf(rows).map((section) => ({
    label: section.heading,
    labelReplayMasked: !unmasked,
    options: section.rows.map(({ row, index }) => ({
      id: row.id,
      label: ledLabel(row, rowWords(row, unmasked, markedLabel(row, query))),
      words: row.label,
      ...(row.faces === undefined
        ? { icon: row.icon }
        : { lead: row.faces, leadWidth: COMBOBOX_LEAD.FACES }),
      detail: rowWords(row, unmasked, row.detail),
      detailWords: Predicate.isString(row.detail) ? row.detail : undefined,
      detailUnder: row.detailUnder,
      hint: rowWords(row, unmasked, rowHint(row)),
      replayMasked: row.replayMasked,
      disabled: row.disabled !== undefined,
      opens: row.submenu !== undefined,
      current:
        checkboxes || row.folded !== undefined || (value === undefined && checked === undefined)
          ? undefined
          : row.id === value || checked?.has(row.id) === true,
      checked: checkboxes && row.folded === undefined ? checked?.has(row.id) === true : undefined,
      folded: row.folded,
      tally: row.tally,
      card: row.card,
      more:
        row.actions === undefined
          ? undefined
          : {
              thing: row.actions.thing,
              expanded: more.expanded === index,
              onPress: () => more.onPress(index),
            },
    })),
  }));
}

function rowWords(row: MenuRow, unmasked: boolean, words: React.ReactNode): React.ReactNode {
  if (words === undefined || words === null) return words;

  return <ReplayWords masked={!unmasked || row.replayMasked}>{words}</ReplayWords>;
}

function submenuOptions(open: Submenu, unmasked: boolean): ComboboxOption[] {
  return open.rows.map((row) => ({
    id: row.id,
    label: ledLabel(row, rowWords(row, unmasked, row.label)),
    icon: row.icon,
    detail: rowWords(row, unmasked, row.detail),
    detailWords: Predicate.isString(row.detail) ? row.detail : undefined,
    detailUnder: row.detailUnder,
    hint: rowWords(row, unmasked, rowHint(row)),
    replayMasked: row.replayMasked,
    card: row.card,
    disabled: row.disabled !== undefined,
    current: row.id === open.value,
  }));
}

function Head({ head, unmasked }: { head: MenuHead; unmasked: boolean }): React.JSX.Element {
  return (
    <div className={HEAD}>
      {head.back === undefined ? null : (
        <BackButton
          label={head.back.label}
          place={head.back.label}
          command={NO_BACK_KEY}
          keepFocus
          tabbable={false}
          onBack={head.back.onBack}
        />
      )}
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.LABEL}>
        <ReplayWords masked={!unmasked}>{head.words}</ReplayWords>
      </Text>
    </div>
  );
}

function FootNote({ words }: { words: React.ReactNode }): React.JSX.Element {
  return (
    <div className={NOTE}>
      <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {words}
      </Text>
    </div>
  );
}

function LastLine({
  line,
  unmasked,
}: {
  line: MenuLastLine;
  unmasked: boolean;
}): React.JSX.Element {
  return (
    <div className={LAST_LINE}>
      <div className={LAST_LINE_BODY}>
        <span className={LAST_LINE_WORDS}>
          {line.glyph === undefined ? null : (
            <GlyphSlot ink={GLYPH_INK.INHERIT} size={ICON_SIZE.SMALL}>
              {line.glyph}
            </GlyphSlot>
          )}
          <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            <ReplayWords masked={!unmasked || line.masked}>{line.words}</ReplayWords>
          </Text>
        </span>
        {line.end === undefined ? null : (
          <span className={LAST_LINE_END}>
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {line.end}
            </Text>
          </span>
        )}
      </div>
      {line.below === undefined ? null : <div className={LAST_LINE_BELOW}>{line.below}</div>}
    </div>
  );
}

function PlacedRow({
  row,
  title,
  titleMasked,
  description,
  disabled,
  onPress,
}: {
  row: MenuRow;
  title: string;
  titleMasked: boolean | undefined;
  description: React.ReactNode;
  disabled: boolean;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <RowHintOptions card={row.card}>
      <ListRow
        leading={row.faces ?? row.icon}
        title={titleMasked === true ? <ReplayPrivate>{title}</ReplayPrivate> : title}
        description={rowWords(row, true, description)}
        meta={rowHint(row)}
        hint={row.card === undefined ? undefined : { Hint: RowHint, label: title }}
        disabled={disabled}
        onPress={onPress}
      />
    </RowHintOptions>
  );
}

function submenuRows(row: MenuRow, submenu: Submenu): React.JSX.Element[] {
  return submenu.rows.map((choice) => (
    <PlacedRow
      key={choice.id}
      row={choice}
      title={row.label}
      titleMasked={row.replayMasked}
      description={choice.label}
      disabled={row.disabled !== undefined}
      onPress={() => submenu.onPick(choice.id)}
    />
  ));
}

export function MenuRowList({
  label,
  rows,
  onPick,
}: {
  label: string;
  rows: readonly MenuRow[];
  onPick: (id: string) => void;
}): React.JSX.Element {
  return (
    <>
      {sectionsOf(rows).map((section) => {
        const first = section.rows[0]?.row.id;

        return (
          <Fragment key={first}>
            {section.heading === undefined ? null : (
              <div className={HEADING} aria-hidden="true">
                <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.GROUP}>
                  {section.heading}
                </Text>
              </div>
            )}
            <List label={section.heading ?? label} density={LIST_DENSITY.DENSE}>
              {section.rows.flatMap(({ row }) =>
                row.submenu === undefined
                  ? [
                      <PlacedRow
                        key={row.id}
                        row={row}
                        title={row.label}
                        titleMasked={row.replayMasked}
                        description={row.detail}
                        disabled={row.disabled !== undefined}
                        onPress={() => onPick(row.id)}
                      />,
                    ]
                  : submenuRows(row, row.submenu),
              )}
            </List>
          </Fragment>
        );
      })}
    </>
  );
}

export function SearchableMenu(
  props: {
    id: string;
    label: string;
    placeholder?: string | undefined;
    rows: readonly MenuRow[];
    value: string | undefined;
    checked?: ReadonlySet<string> | undefined;
    checkboxes?: boolean | undefined;
    note?: React.ReactNode;
    noMatch: string;
    onSearch?: ((query: string) => void) | undefined;
    onQuery?: ((query: string) => void) | undefined;
    onPick: (id: string) => void;
    onFold?: ((id: string, folded: boolean) => void) | undefined;
    onClose: () => void;
    onLeave: (left: EventTarget | null) => void;
    foot?: readonly FootRow[] | undefined;
    head?: MenuHead | undefined;
    lead?: React.ReactNode;
    tray?: MenuTray | undefined;
    lastLine?: MenuLastLine | undefined;
    leaving?: boolean | undefined;
    ref?: ((element: HTMLElement | null) => void) | undefined;
    replayUnmasked?: boolean | undefined;
  } & SearchableMenuPlace,
): React.JSX.Element {
  const { rows, value, onPick } = props;
  const unmasked = props.replayUnmasked === true;
  const leaving = props.leaving === true;
  const sheeted = () => props.layer !== SEARCHABLE_MENU_LAYER.EMBEDDED && inNarrowRoom();
  const [sheet, setSheet] = useState(sheeted);
  const [query, setQuery] = useState("");
  const answered = props.onSearch !== undefined;
  const matches = answered ? rows : matchingRows(rows, query);
  const foot = props.foot ?? [];
  const [highlight, setHighlightAt] = useState<{ index: number; id: string | undefined }>();

  const setHighlight = (index: number | undefined) =>
    setHighlightAt(index === undefined ? undefined : { index, id: matches[index]?.id });

  const movedRow =
    highlight?.id === undefined ? -1 : matches.findIndex((row) => row.id === highlight.id);

  const chosen = matches.findIndex((row) => row.id === value);

  const rowAt = (index: number): RowAt => {
    const footIndex = index - matches.length;

    return footIndex >= 0
      ? { pinned: true, row: foot[footIndex], footIndex }
      : { pinned: false, row: matches[index], footIndex: undefined };
  };

  const blocked = (index: number) => rowAt(index).row?.disabled !== undefined;

  const at = highlightOver({
    moved: movedRow >= 0 ? movedRow : highlight?.index,
    chosen,
    first: firstOpen(matches),
    count: matches.length + foot.length,
    blocked,
  });

  const lit = rowAt(at);
  const branch = lit.pinned ? lit.row?.submenu : besideOf(lit.row);
  const [submenu, setSubmenu] = useState<{ moved: number | undefined } | undefined>(undefined);
  const [place, setPlace] = useState<SubmenuPlace>(SUBMENU_FIRST_PLACE);
  const [page, setPage] = useState<SheetPage | undefined>(undefined);
  const [wasLeaving, setWasLeaving] = useState(leaving);

  if (wasLeaving !== leaving) {
    setWasLeaving(leaving);

    if (!leaving) {
      setQuery("");
      setHighlightAt(undefined);
      setSubmenu(undefined);
      setPage(undefined);
      setSheet(sheeted());
    }
  }

  const paged =
    page === undefined
      ? undefined
      : page.pinned
        ? foot.find((row) => row.id === page.id)?.submenu
        : besideOf(rows.find((row) => row.id === page.id));

  const open = sheet ? paged : branch !== undefined && submenu !== undefined ? branch : undefined;
  const subChosen = open?.rows.findIndex((row) => row.id === open.value) ?? -1;

  const subAt = highlightOver({
    moved: submenu?.moved,
    chosen: subChosen,
    first: open === undefined ? NOWHERE : open.rows.findIndex((row) => row.disabled === undefined),
    count: open?.rows.length ?? 0,
    blocked: (index) => open?.rows[index]?.disabled !== undefined,
  });

  const listId = useId();
  const footId = useId();
  const submenuId = useId();
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLElement | null>(null);
  const searching = props.placeholder !== undefined;
  const ownerRef = props.ref;

  const holdSurface = useCallback(
    (element: HTMLElement | null) => {
      surface.current = element;
      ownerRef?.(element);
    },
    [ownerRef],
  );

  const [rowBox, setRowBox] = useState<{ top: number; height: number } | undefined>(undefined);

  useEffect(() => {
    if (leaving) return;

    if (sheet) list.current?.focus({ preventScroll: true });
    else (field.current ?? list.current)?.focus();
  }, [leaving, sheet, page]);

  const openAt = sheet || open === undefined ? undefined : at;
  const listedAt = !sheet && open !== undefined && !lit.pinned ? at : undefined;
  useLayoutEffect(() => {
    if (listedAt === undefined) return setRowBox(undefined);

    const row = document
      .getElementById(comboboxOptionId(listId, listedAt))
      ?.getBoundingClientRect();

    const menu = surface.current?.getBoundingClientRect();

    if (row === undefined || menu === undefined) return setRowBox(undefined);
    setRowBox({ top: row.top - menu.top, height: row.height });
  }, [listedAt, listId]);

  const keepsToWindow =
    props.layer !== SEARCHABLE_MENU_LAYER.EMBEDDED && props.bounds === POPOVER_BOUNDS.WINDOW;

  useLayoutEffect(() => {
    const branch = panel.current?.parentElement;

    if (openAt === undefined || panel.current === null || branch == null) return;
    const bounds = panel.current.getBoundingClientRect();
    const row = branch.getBoundingClientRect();

    const room = roomAround(
      panel.current,
      keepsToWindow ? POPOVER_BOUNDS.WINDOW : POPOVER_BOUNDS.ROOM,
      clipsAround(panel.current),
    );

    const pastRight = Math.max(row.right + SUBMENU_GAP + bounds.width - room.right, 0);
    const pastLeft = Math.max(room.left - (row.left - SUBMENU_GAP - bounds.width), 0);

    const side =
      pastRight === 0 || (pastLeft > 0 && pastRight <= pastLeft)
        ? SUBMENU_SIDE.RIGHT
        : SUBMENU_SIDE.LEFT;

    setPlace({
      side,
      shift: side === SUBMENU_SIDE.RIGHT ? pastRight : pastLeft,
      stand: bounds.bottom > room.bottom ? SUBMENU_STAND.UP : SUBMENU_STAND.DOWN,
    });
  }, [openAt, rowBox, keepsToWindow]);

  const moveTo = (index: number | undefined) => {
    setHighlight(index);
    setSubmenu(undefined);
  };

  const openSubmenu = (index: number) => {
    if (openAt !== index) setPlace(SUBMENU_FIRST_PLACE);
    setSubmenu({ moved: undefined });
    const { pinned, row } = rowAt(index);

    if (sheet && row !== undefined) setPage({ pinned, id: row.id });
  };

  const closeSubmenu = () => {
    setSubmenu(undefined);
    setPage(undefined);
  };

  const chooseRow = (row: MenuRow, index: number) => {
    if (row.disabled !== undefined) return;

    if (row.folded !== undefined) return props.onFold?.(row.id, !row.folded);

    if (row.submenu === undefined) return onPick(row.id);
    setHighlight(index);
    openSubmenu(index);
  };

  const pressMore = (index: number) => {
    setHighlight(index);

    if (openAt === index) closeSubmenu();
    else openSubmenu(index);
  };

  const pressFoot = (row: FootRow, index: number) => {
    if (row.disabled !== undefined) return;

    if (row.submenu !== undefined) {
      setHighlight(matches.length + index);
      openSubmenu(matches.length + index);
    } else if (row.toggle !== undefined) row.toggle.onToggle();
    else row.onPress?.();
  };

  const pickIn = (shown: Submenu, id: string) => {
    if (sheet && shown.stays === true) setPage(undefined);
    else if (sheet) props.onClose();
    shown.onPick(id);
  };

  const footed = foot.length > 0;

  const controlled =
    sheet && open !== undefined
      ? [submenuId]
      : [listId, ...(footed ? [footId] : []), ...(open === undefined ? [] : [submenuId])];

  const optionId = (index: number) => comboboxOptionId(listId, index);
  const footRowId = (index: number) => `${footId}-row-${index}`;
  const subOptionId = (index: number) => comboboxOptionId(submenuId, index);
  const listActive = !lit.pinned && lit.row !== undefined ? optionId(at) : undefined;
  const footActive = lit.pinned && lit.row !== undefined ? footRowId(lit.footIndex) : undefined;
  const subActive = open !== undefined && subAt >= 0 ? subOptionId(subAt) : undefined;

  const pick = (index: number) => {
    if (open !== undefined) {
      const row = open.rows[index];

      if (row !== undefined && row.disabled === undefined) pickIn(open, row.id);

      return;
    }

    const { pinned, row, footIndex } = rowAt(index);

    if (row === undefined) return;

    if (pinned) pressFoot(row, footIndex);
    else chooseRow(row, index);
  };

  const foldAround = (event: ComboboxKey) => {
    const headAt = matches.findLastIndex((row, index) => index <= at && row.folded !== undefined);
    const head = matches[headAt];

    if (head === undefined) return;
    event.preventDefault();
    setHighlight(headAt);

    if (head.folded === false) props.onFold?.(head.id, true);
  };

  const steered = open === undefined ? at : subAt;

  const keys = useComboboxField({
    open: true,
    active: steered,
    count: open === undefined ? matches.length + foot.length : open.rows.length,
    skipped: open === undefined ? blocked : (index) => open.rows[index]?.disabled !== undefined,
    controls: controlled.join(" "),
    activeId: subActive ?? listActive ?? footActive,
    onActiveChange: (index) => {
      if (!sheet) (field.current ?? list.current)?.focus();
      else if (document.activeElement !== field.current)
        list.current?.focus({ preventScroll: true });

      if (open === undefined) setHighlight(index);
      else setSubmenu({ moved: index });
    },
    onChoose: pick,
    onEnter: () => pick(steered),
    onEscape: () => {
      if (open !== undefined && !sheet) closeSubmenu();
      else props.onClose();
    },
    onKey: (event) => {
      if (event.key === "ArrowLeft" && open !== undefined) {
        event.preventDefault();
        closeSubmenu();
      } else if (event.key === "ArrowRight" && branch !== undefined && open === undefined) {
        event.preventDefault();
        openSubmenu(at);
      } else if (event.key === "ArrowRight" && !lit.pinned && lit.row?.folded === true) {
        event.preventDefault();
        props.onFold?.(lit.row.id, false);
      } else if (event.key === "ArrowLeft" && !lit.pinned) {
        foldAround(event);
      }
    },
  });

  const onKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target === field.current || event.target === list.current) return;

    if (event.key === "Enter") return;
    keys.onKeyDown(event);
  };

  const aim = useSubmenuAim(panel, !sheet && open !== undefined);
  const offRows = useRef(false);

  const hoverRow = (index: number) => {
    if (index === at && open !== undefined) return;

    if (sheet || matches[index]?.submenu === undefined) return moveTo(index);
    setHighlight(index);
    openSubmenu(index);
  };

  const hoverFoot = (row: FootRow, index: number) => {
    if (index === lit.footIndex && (sheet || open !== undefined || row.submenu === undefined))
      return;
    setHighlight(matches.length + index);

    if (sheet || row.submenu === undefined) setSubmenu(undefined);
    else openSubmenu(matches.length + index);
  };

  const hoverOff = (event: React.MouseEvent<HTMLElement>) => {
    const target = event.target;

    if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;

    offRows.current =
      panel.current?.contains(target) !== true && target.closest(LIT_BY_POINTER) === null;

    if (!offRows.current || (at === NOWHERE && open === undefined)) return;
    aim(() => {
      if (offRows.current) moveTo(NOWHERE);
    });
  };

  const submenuBody = (shown: Submenu) => (
    <>
      <ComboboxList
        ref={sheet ? list : undefined}
        id={submenuId}
        label={shown.label}
        groups={[
          {
            label: shown.heading,
            labelReplayMasked: !unmasked,
            options: submenuOptions(shown, unmasked),
          },
        ]}
        active={subAt}
        onActiveChange={(moved) => setSubmenu({ moved })}
        onChoose={(_index, option) => pickIn(shown, option.id)}
        steer={sheet ? keys : undefined}
      />
      {shown.note === undefined ? null : (
        <FootNote words={<ReplayWords masked={!unmasked}>{shown.note}</ReplayWords>} />
      )}
    </>
  );

  const submenuSurface = (shown: Submenu) => (
    <MenuSurface
      ref={panel}
      className={SUBMENU}
      inset={MENU_SURFACE_INSET.NONE}
      data-side={place.side}
      data-stand={place.stand}
      data-hinted={shown.rows.some((row) => row.detailUnder === true) ? "" : undefined}
      data-wide={shown.width === SUBMENU_WIDTH.WIDE ? "" : undefined}
      style={cssCustomProperties({ "--ui-submenu-shift": `${place.shift}px` })}
      onMouseDown={(event) => event.preventDefault()}
    >
      {submenuBody(shown)}
    </MenuSurface>
  );

  const searchField = searching ? (
    <SearchField
      ref={field}
      look={sheet || props.tray !== undefined ? SEARCH_FIELD_LOOK.WELL : SEARCH_FIELD_LOOK.MENU}
      label={props.placeholder ?? props.label}
      placeholder={props.placeholder}
      value={query}
      combobox={keys}
      onChange={(typed) => {
        setQuery(typed);
        props.onSearch?.(typed);
        props.onQuery?.(typed);
        const first = answered ? NOWHERE : firstOpen(matchingRows(rows, typed));
        moveTo(first === NOWHERE ? undefined : first);
      }}
    />
  ) : null;

  const rowList = (
    <ComboboxList
      ref={list}
      id={listId}
      label={props.label}
      groups={menuOptionGroups(
        matches,
        value,
        props.checked,
        props.checkboxes === true,
        answered ? "" : query,
        unmasked,
        {
          expanded: listedAt,
          onPress: pressMore,
        },
      )}
      active={at}
      onActiveChange={(index) => aim(() => hoverRow(index))}
      onChoose={(index) => {
        const row = matches[index];

        if (row !== undefined) chooseRow(row, index);
      }}
      steer={searching && !sheet ? undefined : keys}
      look={props.tray === undefined ? COMBOBOX_LOOK.MENU : COMBOBOX_LOOK.TRAY}
      note={props.note}
      empty={props.note === undefined ? props.noMatch : undefined}
    />
  );

  const holdFocus = () => (field.current ?? list.current)?.focus({ preventScroll: true });

  const tray: MenuTray | undefined =
    props.tray === undefined
      ? undefined
      : {
          ...props.tray,
          chips: props.tray.chips.map((chip) => ({
            ...chip,
            onRemove: () => {
              holdFocus();
              chip.onRemove();
            },
          })),
          onClear: () => {
            holdFocus();
            props.tray?.onClear();
          },
        };

  const lead = props.lead === undefined ? null : <div className={LEAD}>{props.lead}</div>;

  const beside = sheet ? undefined : open;

  const pinnedRows = footed ? (
    <div id={footId} className={FOOT}>
      {foot.map((row, index) => {
        const item = (
          <MenuItem
            action={{
              label: row.label,
              replayMasked: !unmasked,
              ...(row.icon === undefined ? undefined : { icon: row.icon }),
              tag: row.tag,
              hint: row.detail === undefined ? undefined : row.detail,
              onSelect: () => pressFoot(row, index),
              disabled: row.disabled !== undefined,
              checked: row.toggle?.on,
              mark: row.toggle === undefined ? undefined : MENU_ITEM_MARK.SWITCH,
              opens: row.submenu !== undefined,
            }}
            steered={{
              id: footRowId(index),
              highlighted: index === lit.footIndex,
              expanded: index === lit.footIndex && beside !== undefined,
              onHover: () => aim(() => hoverFoot(row, index)),
            }}
            onChoose={() => pressFoot(row, index)}
          />
        );

        const branch = (
          <div className={BRANCH}>
            {item}
            {index === lit.footIndex && beside !== undefined ? submenuSurface(beside) : null}
          </div>
        );

        return row.disabled === undefined ? (
          <Fragment key={row.id}>{branch}</Fragment>
        ) : (
          <Tooltip key={row.id} label={row.disabled}>
            {branch}
          </Tooltip>
        );
      })}
    </div>
  ) : null;

  const footRows = (
    <>
      {pinnedRows}
      {props.lastLine === undefined ? null : <LastLine line={props.lastLine} unmasked={unmasked} />}
    </>
  );

  if (sheet) {
    return (
      <MenuSheetFrame
        id={props.id}
        open={!leaving}
        initialFocus={list}
        hold={ownerRef}
        name={open?.label ?? props.head?.words ?? tray?.title ?? props.label}
        detail={open === undefined ? undefined : props.label}
        replayUnmasked={unmasked}
        back={open === undefined ? props.head?.back : { label: props.label, onBack: closeSubmenu }}
        field={open === undefined ? searchField : undefined}
        onAway={props.onClose}
        onKeyDown={onKey}
      >
        {open === undefined ? (
          <>
            {lead}
            {tray === undefined ? null : <TrayChips tray={tray} clears />}
            {rowList}
            {footRows}
          </>
        ) : (
          submenuBody(open)
        )}
      </MenuSheetFrame>
    );
  }

  const menu = (
    <MenuSurface
      ref={holdSurface}
      id={props.id}
      className={tray === undefined ? MENU : `${MENU} ${TRAY}`}
      inset={tray === undefined ? MENU_SURFACE_INSET.NONE : MENU_SURFACE_INSET.MENU}
      role="dialog"
      aria-label={props.label}
      leaving={leaving}
      onKeyDown={onKey}
      onMouseMove={hoverOff}
      onBlur={(event) => props.onLeave(event.relatedTarget)}
    >
      {props.head === undefined ? null : <Head head={props.head} unmasked={unmasked} />}
      {lead}
      {tray === undefined ? (
        <>
          {searchField}
          {rowList}
        </>
      ) : (
        <div className={TRAY_CARD}>
          <TrayHead tray={tray} />
          <div className="ui-menu-tray-search flex flex-none flex-col px-ui-6 pt-ui-12">
            {searchField}
          </div>
          <TrayChips tray={tray} />
          {rowList}
        </div>
      )}
      {open === undefined || lit.pinned || rowBox === undefined ? null : (
        <div className={ROW_BRANCH} style={{ top: rowBox.top, height: rowBox.height }}>
          {submenuSurface(open)}
        </div>
      )}
      {footRows}
      {tray === undefined ? null : <TrayHints />}
    </MenuSurface>
  );

  if (props.layer === SEARCHABLE_MENU_LAYER.EMBEDDED) return menu;

  return (
    <AnchoredPopover
      open={!leaving}
      align={props.align}
      side={props.side}
      bounds={props.bounds}
      width={props.width ?? POPOVER_WIDTH.REGULAR}
    >
      {menu}
    </AnchoredPopover>
  );
}
