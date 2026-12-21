import { SELECTION_WORDS } from "@repo/features/words";
import { Predicate } from "effect";
import {
  type CSSProperties,
  createContext,
  type DragEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEventHandler,
  type ReactNode,
  type RefCallback,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { cssCustomProperties } from "../../css.js";
import { ChevronRightIcon, FoldChevronIcon } from "../../icons/lucide-glyphs.js";
import { middleOpensTab, preventFocusMove } from "../../middle-press.js";
import { said } from "../../said.js";
import { ReplayWords } from "../../session-replay-marks.js";
import { Checkbox as ShadcnCheckbox } from "../../shadcn/checkbox.js";
import type { StatusTone } from "../../status-tone.js";
import { useClipped } from "../../use-clipped.js";
import { BUTTON_SIZE } from "../button/button.js";
import { CARD_CORNER, CARD_PADDING, CARD_SHADOW, Card } from "../card/card.js";
import { GLYPH_PLACE_CONTROL } from "../glyph-slot/glyph-slot.js";
import { InlineRefStillScope } from "../inline-ref/inline-ref-fit.js";
import { withContextMenu } from "../menu/context-menu.js";
import { useLinkAddress } from "../menu/link-address.js";
import {
  ROVING_STOP,
  type RovingStop,
  rovingItem,
  useRovingKeys,
} from "../roving-keys/roving-keys.js";
import { type ListRowMenu, useRowMenu } from "../row-menu/row-menu.js";
import {
  holdRun,
  type ListSelection,
  ListSelectionContext,
  selectableRow,
  selectionRoot,
  useListSelection,
} from "../selection/list-selection.js";
import { SELECT_BOX_PLACE, SelectBox } from "../selection/select-box.js";
import { SwitchRoom } from "../switch/switch.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import {
  PlacedItem,
  reachInRun,
  VIRTUAL_ROWS_ANCHOR,
  type VirtualRowMeasurements,
  type VirtualRowPlace,
  VirtualRows,
  type VirtualRowsHandle,
} from "../virtual-rows/virtual-rows.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";
import type { ListRowHint } from "./list-row-hint.js";

export type { ListRowMenu } from "../row-menu/row-menu.js";

export type { ListSelection } from "../selection/list-selection.js";

export const LIST_ROW_CURRENT = {
  PAGE: "page",
  ITEM: "true",
} as const;

export type ListRowCurrent = (typeof LIST_ROW_CURRENT)[keyof typeof LIST_ROW_CURRENT];

export const LIST_ROW_CURRENT_LOOK = {
  SHEET: "sheet",
  TINT: "tint",
  FILL: "fill",
} as const;

export type ListRowCurrentLook = (typeof LIST_ROW_CURRENT_LOOK)[keyof typeof LIST_ROW_CURRENT_LOOK];

export const LIST_ROW_META = {
  MIDDLE: "middle",
  TITLE: "title",
  LAST: "last",
} as const;

export type ListRowMeta = (typeof LIST_ROW_META)[keyof typeof LIST_ROW_META];

export const LIST_ROW_LEADING_AT = {
  HEAD: "head",
  SIDE: "side",
} as const;

export type ListRowLeadingAt = (typeof LIST_ROW_LEADING_AT)[keyof typeof LIST_ROW_LEADING_AT];

export const LIST_ROW_TITLE_LINES = {
  ONE: "one",
  TWO: "two",
} as const;

export type ListRowTitleLines = (typeof LIST_ROW_TITLE_LINES)[keyof typeof LIST_ROW_TITLE_LINES];

export const LIST_ROW_ACTIONS = {
  ALWAYS: "always",
  HOVER: "hover",
} as const;

export type ListRowActions = (typeof LIST_ROW_ACTIONS)[keyof typeof LIST_ROW_ACTIONS];

export const LIST_ROW_LEAD = {
  DESCRIPTION: "description",
  INLINE: "inline",
  ABOVE: "above",
} as const;

export type ListRowLeadAt = (typeof LIST_ROW_LEAD)[keyof typeof LIST_ROW_LEAD];

export interface ListRowLead {
  readonly icon: ReactNode;
  readonly label: ReactNode;
}

export interface ListRowFold {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onOpenAll?: ((open: boolean) => void) | undefined;
  readonly label: string;
}

function foldAsked(fold: ListRowFold, open: boolean, every: boolean): void {
  if (every && fold.onOpenAll !== undefined) fold.onOpenAll(open);
  else fold.onOpenChange(open);
}

export interface ListRowShortcut {
  readonly chord: ReactNode;
  readonly keys: string;
}

export interface ListRowDrop {
  readonly over: boolean;
  readonly onDragOver: (event: DragEvent<HTMLElement>) => void;
  readonly onDragLeave: (event: DragEvent<HTMLElement>) => void;
  readonly onDrop: (event: DragEvent<HTMLElement>) => void;
}

export interface ListRowDropProps {
  readonly "data-drop-target"?: "true" | undefined;
  readonly onDragOver?: ((event: DragEvent<HTMLElement>) => void) | undefined;
  readonly onDragLeave?: ((event: DragEvent<HTMLElement>) => void) | undefined;
  readonly onDrop?: ((event: DragEvent<HTMLElement>) => void) | undefined;
}

export function rowDropProps(drop: ListRowDrop | undefined): ListRowDropProps {
  if (drop === undefined) return {};

  return {
    "data-drop-target": drop.over ? "true" : undefined,
    onDragOver: drop.onDragOver,
    onDragLeave: drop.onDragLeave,
    onDrop: drop.onDrop,
  };
}

export interface ListRowNest {
  readonly position: number;
  readonly size: number;
  readonly rails?: readonly boolean[] | undefined;
}

const LINEAGE = {
  ELBOW: "elbow",
  THROUGH: "through",
} as const;

function LineageTree({
  depth,
  nest,
}: {
  depth: number;
  nest: ListRowNest | undefined;
}): React.JSX.Element | null {
  if (depth === 0 || nest === undefined) return null;
  const rails = nest.rails ?? [];
  const last = nest.position >= nest.size;

  const line = (back: number, look: (typeof LINEAGE)[keyof typeof LINEAGE], key?: number) => (
    <span
      key={key}
      aria-hidden
      className="ui-list-row-lineage"
      data-lineage={look}
      style={cssCustomProperties({ "--ui-list-row-lineage-back": back })}
    />
  );

  return (
    <>
      {rails.map((through, at) => (through ? line(depth - at, LINEAGE.THROUGH, at) : null))}
      {last ? null : line(1, LINEAGE.THROUGH)}
      {line(1, LINEAGE.ELBOW)}
    </>
  );
}

type NestedItemResult = {
  "aria-level"?: number;
  "aria-posinset"?: number;
  "aria-setsize"?: number;
};

export function nestedItem(depth: number, nest: ListRowNest | undefined): NestedItemResult {
  if (nest === undefined) return depth === 0 ? {} : { "aria-level": depth + 1 };

  return { "aria-level": depth + 1, "aria-posinset": nest.position, "aria-setsize": nest.size };
}

export const LIST_VARIANT = {
  PLAIN: "plain",
  CARD: "card",
} as const;

export type ListVariant = (typeof LIST_VARIANT)[keyof typeof LIST_VARIANT];

export const LIST_DENSITY = {
  REGULAR: "regular",
  COMPACT: "compact",
  DENSE: "dense",
} as const;

export type ListDensity = (typeof LIST_DENSITY)[keyof typeof LIST_DENSITY];

export const LIST_INSET = {
  LIST: "list",
  ROW: "row",
} as const;

export type ListInset = (typeof LIST_INSET)[keyof typeof LIST_INSET];

export const LIST_ROW_INK = {
  TEXT: "text",
  SIDEBAR: "sidebar",
} as const;

export type ListRowInk = (typeof LIST_ROW_INK)[keyof typeof LIST_ROW_INK];

const LIST_CLASS = "ui-list flex list-none flex-col gap-list-gap p-0 data-[variant=card]:gap-0";

const ONLY_ROW_MENU_OPEN =
  "has-[>.ui-list>li.ui-list-row[data-menu-open=true]:only-of-type]:border-border-menu-open";

function framed(variant: ListVariant, list: React.JSX.Element): React.JSX.Element {
  if (variant !== LIST_VARIANT.CARD) return list;

  return (
    <Card
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.FLUSH}
      shadow={CARD_SHADOW.CARD}
      className={ONLY_ROW_MENU_OPEN}
    >
      {list}
    </Card>
  );
}

const ROW_CLASS =
  "ui-list-row group/list-row grid min-w-0 grid-cols-list-row items-center ms-list-row-nest font-sans text-foreground [transition:transform_var(--ui-duration-fast)_var(--ui-spring-fast),--ui-list-row-hover_var(--ui-duration-hover)_var(--ui-motion-exit),opacity_var(--ui-duration-quick)_var(--ui-motion-exit)]";

const FOLD_CLASS =
  "ui-list-row-fold col-[leading] row-1 z-1 grid min-h-control-icon min-w-control-icon cursor-press place-items-center rounded-control border-0 bg-transparent p-0 text-muted-foreground";

const FOLD_KEY_OPENS: ReadonlyMap<string, boolean> = new Map([
  ["ArrowRight", true],
  ["ArrowLeft", false],
]);

const MAIN_CLASS =
  "ui-list-row-main col-[leading-start/end-end] row-1 m-0 grid min-w-0 grid-cols-subgrid items-center border-0 bg-transparent text-start text-inherit [font:inherit]";

const MAIN_APART_CLASS =
  "ui-list-row-main col-[leading-start/text-end] row-1 m-0 grid min-w-0 grid-cols-subgrid items-center border-0 bg-transparent text-start text-inherit [font:inherit]";

const END_PARTS_CLASS =
  "ui-list-row-end col-[end] flex min-w-0 items-center justify-self-end gap-icon-gap";

const END_APART_CLASS = `${END_PARTS_CLASS} ps-icon-gap row-1 cursor-press`;

const METADATA_CONTROL = "a, button, [role='button'], [role='link']";

const MAIN_BUTTON_CLASS = `${MAIN_CLASS} cursor-press disabled:cursor-default`;

const MAIN_APART_BUTTON_CLASS = `${MAIN_APART_CLASS} cursor-press disabled:cursor-default`;

const LEADING_CLASS = `ui-list-row-leading col-[leading] me-icon-gap inline-flex text-muted-foreground [&>.ui-provider-mark]:text-foreground [&>svg]:size-control-icon ${GLYPH_PLACE_CONTROL}`;

const LEADING_TONED_CLASS = `ui-list-row-leading col-[leading] me-icon-gap inline-flex text-tone-ink [&>.ui-provider-mark]:text-foreground [&>svg]:size-control-icon ${GLYPH_PLACE_CONTROL}`;

const END_CLASS = `${END_PARTS_CLASS} ms-icon-gap`;

const CHEVRON_CLASS =
  "ui-list-row-chevron inline-flex flex-none text-muted-foreground transition-opacity duration-(--ui-duration-hover) ease-plain [&>svg]:size-ui-12";

const LEAD_CLASS = {
  [LIST_ROW_LEAD.DESCRIPTION]:
    "ui-list-row-lead me-ui-4 inline-flex max-w-list-row-lead items-center gap-icon-gap-compact rounded-ui-6 bg-fill-strong px-ui-4 py-0 align-bottom text-muted-foreground",
  [LIST_ROW_LEAD.INLINE]:
    "ui-list-row-lead inline-flex max-w-full items-center gap-icon-gap-compact align-bottom text-muted-foreground",
  [LIST_ROW_LEAD.ABOVE]: "ui-list-row-lead flex min-w-0 items-center gap-icon-gap-regular",
} as const satisfies Record<ListRowLeadAt, string>;

const LEAD_SEPARATOR = " · ";

function plainWords(words: ReactNode): string | undefined {
  return Predicate.isString(words) ? words : undefined;
}

const ListDensityContext = createContext<ListDensity>(LIST_DENSITY.REGULAR);

function rowProperties(depth: number): CSSProperties | undefined {
  return depth === 0 ? undefined : cssCustomProperties({ "--ui-list-row-depth": depth });
}

export interface ListRun {
  readonly scroller: RefObject<HTMLElement | null>;
  readonly shiftedBy?: RefObject<HTMLElement | null> | undefined;
  readonly keys: readonly string[];
  readonly estimate: number;
  readonly gap?: number | undefined;
  readonly overscan?: number | undefined;
  readonly handle?: RefObject<VirtualRowsHandle | null> | undefined;
  readonly measurements?: VirtualRowMeasurements | undefined;
  readonly onMeasurements?: ((measured: VirtualRowMeasurements) => void) | undefined;
  readonly row: (index: number, place: VirtualRowPlace) => ReactNode;
}

const PLACE_KEY_SELECTOR = "[data-place-key]";

function placeKeyOf(item: HTMLElement): string | undefined {
  return item.closest<HTMLElement>(PLACE_KEY_SELECTOR)?.dataset["placeKey"];
}

export function List({
  id,
  label,
  variant = LIST_VARIANT.PLAIN,
  density = LIST_DENSITY.REGULAR,
  inset = LIST_INSET.LIST,
  fingerTall = false,
  joinsWalk = false,
  selection,
  onPointerDown,
  onStepTo,
  rovingStop = ROVING_STOP.HELD,
  run,
  children,
}: {
  id?: string | undefined;
  label: string;
  variant?: ListVariant;
  density?: ListDensity;
  inset?: ListInset;
  fingerTall?: boolean | undefined;
  joinsWalk?: boolean;
  selection?: ListSelection | undefined;
  onPointerDown?: PointerEventHandler<HTMLElement> | undefined;
  onStepTo?: ((placeKey: string) => void) | undefined;
  rovingStop?: RovingStop;
  run?: ListRun | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  const own = useRef<VirtualRowsHandle>(null);
  const handle = run?.handle ?? own;
  const keys = run?.keys;

  const bringIn = useCallback(
    (key: string, then: () => void) => handle.current?.bringIn(key, then) ?? false,
    [handle],
  );

  const stepTo = (item: HTMLElement) => {
    item.focus();
    const key = placeKeyOf(item);

    if (key !== undefined) onStepTo?.(key);
  };

  const roving = useRovingKeys<HTMLElement>({
    stop: rovingStop,
    moveTo: stepTo,
    reach: keys === undefined ? undefined : reachInRun(handle, stepTo),
  });

  const order = useMemo(() => (keys === undefined ? undefined : [keys]), [keys]);
  const chooser = useListSelection(selection, order, keys === undefined ? undefined : bringIn);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!chooser.onKeyDown(event) && !joinsWalk) roving.onKeyDown(event);
  };

  const onFocus = (event: FocusEvent<HTMLElement>) => {
    if (!joinsWalk) roving.onFocus(event);
  };

  const contexts = (rows: ReactNode) => (
    <ListDensityContext value={density}>
      <ListSelectionContext value={chooser.selecting}>{rows}</ListSelectionContext>
    </ListDensityContext>
  );

  if (run !== undefined) {
    return contexts(
      framed(
        variant,
        <VirtualRows
          scroller={run.scroller}
          shiftedBy={run.shiftedBy}
          keys={run.keys}
          estimate={run.estimate}
          gap={run.gap ?? 0}
          overscan={run.overscan}
          anchor={VIRTUAL_ROWS_ANCHOR.START}
          listItems
          holdsFocus
          className={LIST_CLASS}
          aria-label={label}
          onPointerDown={onPointerDown}
          handle={handle}
          measurements={run.measurements}
          onMeasurements={run.onMeasurements}
          block={{
            ...(!joinsWalk && roving),
            id,
            onKeyDown,
            onFocus,
            ...selectionRoot(),
            "data-variant": variant,
            "data-density": density,
            "data-inset": inset,
            "data-finger-tall": fingerTall ? "true" : undefined,
          }}
        >
          {run.row}
        </VirtualRows>,
      ),
    );
  }

  return framed(
    variant,
    <ul
      {...(joinsWalk ? {} : roving)}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      id={id}
      className={LIST_CLASS}
      {...selectionRoot()}
      data-variant={variant}
      data-density={density}
      data-inset={inset}
      data-finger-tall={fingerTall ? "true" : undefined}
      aria-label={label}
      onPointerDown={onPointerDown}
    >
      {contexts(children)}
    </ul>,
  );
}

export const LIST_HEADS_LEAD = {
  NONE: "none",
  GLYPH: "glyph",
  AVATAR: "avatar",
} as const;

export type ListHeadsLead = (typeof LIST_HEADS_LEAD)[keyof typeof LIST_HEADS_LEAD];

export const LIST_HEADS_ACTS = {
  NONE: "none",
  SWITCH: "switch",
} as const;

export type ListHeadsActs = (typeof LIST_HEADS_ACTS)[keyof typeof LIST_HEADS_ACTS];

const HEADS_LEAD_WIDTH = {
  [LIST_HEADS_LEAD.GLYPH]: "w-control-icon",
  [LIST_HEADS_LEAD.AVATAR]: "w-avatar-row",
} as const satisfies Record<Exclude<ListHeadsLead, typeof LIST_HEADS_LEAD.NONE>, string>;

export function ListHead({ children }: { children: string }): React.JSX.Element {
  return (
    <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} truncate>
      {children}
    </Text>
  );
}

export function ListHeads({
  title,
  meta,
  lead = LIST_HEADS_LEAD.NONE,
  acts = LIST_HEADS_ACTS.NONE,
  more = false,
  variant = LIST_VARIANT.PLAIN,
  density = LIST_DENSITY.REGULAR,
  inset = LIST_INSET.LIST,
}: {
  title: string;
  meta: ReactNode;
  lead?: ListHeadsLead;
  acts?: ListHeadsActs;
  more?: boolean;
  variant?: ListVariant;
  density?: ListDensity;
  inset?: ListInset;
}): React.JSX.Element {
  const drawsActs = acts !== LIST_HEADS_ACTS.NONE;

  return (
    <div
      className={`${LIST_CLASS} ui-list-heads`}
      aria-hidden="true"
      data-variant={variant}
      data-density={density}
      data-inset={inset}
    >
      <div
        className={ROW_CLASS}
        data-acts={drawsActs ? "true" : undefined}
        data-more={more ? "true" : undefined}
        data-end="true"
      >
        <div className={MAIN_CLASS}>
          {lead === LIST_HEADS_LEAD.NONE ? null : (
            <span className={`${LEADING_CLASS} ${HEADS_LEAD_WIDTH[lead]}`} />
          )}
          <span className="ui-list-row-text col-[text] min-w-0">
            <ListHead>{title}</ListHead>
          </span>
          <span className={END_CLASS}>
            <span className="ui-list-row-meta">{meta}</span>
          </span>
        </div>
        {drawsActs ? (
          <div className="ui-list-row-actions row-1 flex items-center gap-ui-4">
            <SwitchRoom />
          </div>
        ) : null}
        {more ? (
          <div className="ui-list-row-more row-1 flex items-center">
            <span className="inline-flex size-control" />
          </div>
        ) : null}
      </div>
    </div>
  );
}

const GROUP_HEAD_CLASS =
  "ui-list-group-head flex min-w-0 items-center gap-icon-gap px-row-inset pt-ui-12 pb-ui-4 text-muted-foreground [&_svg]:size-control-icon [&_svg]:flex-none";

export function ListGroupHead({
  label,
  leading,
  place,
}: {
  label: ReactNode;
  leading?: ReactNode;
  place?: VirtualRowPlace | undefined;
}): React.JSX.Element {
  const { ref: placeRef, style, ...placed } = place ?? {};

  return (
    <li {...placed} ref={placeRef} className={GROUP_HEAD_CLASS} style={style}>
      {leading}
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.GROUP} truncate>
        {label}
      </Text>
    </li>
  );
}

export function ListRow({
  leading,
  leadingControl = false,
  title,
  titleReplayMasked = false,
  description,
  descriptionReplayMasked = false,
  descriptionWraps = false,
  foot,
  lead,
  leadAt = LIST_ROW_LEAD.DESCRIPTION,
  attachments,
  attachmentsOpen = false,
  meta,
  metaAt = LIST_ROW_META.MIDDLE,
  leadingAt = LIST_ROW_LEADING_AT.HEAD,
  metaPresses = false,
  titleLines = LIST_ROW_TITLE_LINES.ONE,
  actions,
  actionsAt = LIST_ROW_ACTIONS.ALWAYS,
  shortcut,
  onPress,
  onPoint,
  onOpenInTab,
  linkHref,
  current,
  unread,
  muted,
  tone,
  latent = false,
  hint,
  density,
  ink = LIST_ROW_INK.TEXT,
  currentLook = LIST_ROW_CURRENT_LOOK.SHEET,
  menuOpen = false,
  chevron = false,
  checked,
  keepFocus = false,
  disabled = false,
  tabbable,
  onTitleClipped,
  id,
  selectKey,
  selectBox = false,
  ref,
  onKeyDown,
  menu,
  more = true,
  depth = 0,
  nest,
  lineage = false,
  fold,
  describedAs,
  unreadWords,
  place,
  placeKey,
  drop,
}: {
  leading?: ReactNode;
  leadingControl?: boolean | undefined;
  title: ReactNode;
  titleReplayMasked?: boolean | undefined;
  description?: ReactNode;
  descriptionReplayMasked?: boolean | undefined;
  descriptionWraps?: boolean | undefined;
  foot?: ReactNode;
  lead?: ListRowLead | undefined;
  leadAt?: ListRowLeadAt | undefined;
  attachments?: ReactNode;
  attachmentsOpen?: boolean | undefined;
  meta?: ReactNode;
  metaAt?: ListRowMeta;
  leadingAt?: ListRowLeadingAt | undefined;
  metaPresses?: boolean | undefined;
  titleLines?: ListRowTitleLines;
  actions?: ReactNode;
  actionsAt?: ListRowActions;
  shortcut?: ListRowShortcut | undefined;
  onPress?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
  onPoint?: ((over: boolean) => void) | undefined;
  onOpenInTab?: (() => void) | undefined;
  linkHref?: string | undefined;
  current?: ListRowCurrent | undefined;
  unread?: boolean | undefined;
  muted?: boolean | undefined;
  tone?: StatusTone | undefined;
  latent?: boolean | undefined;
  hint?: { readonly Hint: ListRowHint; readonly label: string } | undefined;
  density?: ListDensity | undefined;
  ink?: ListRowInk | undefined;
  currentLook?: ListRowCurrentLook | undefined;
  menuOpen?: boolean | undefined;
  chevron?: boolean | undefined;
  checked?: boolean | undefined;
  keepFocus?: boolean | undefined;
  disabled?: boolean | undefined;
  tabbable?: boolean | undefined;
  onTitleClipped?: ((clipped: boolean) => void) | undefined;
  id?: string | undefined;
  selectKey?: string | undefined;
  selectBox?: boolean | undefined;
  ref?: RefCallback<HTMLElement> | undefined;
  onKeyDown?: ((event: KeyboardEvent<HTMLElement>) => void) | undefined;
  menu?: ListRowMenu | undefined;
  more?: boolean | undefined;
  depth?: number | undefined;
  nest?: ListRowNest | undefined;
  lineage?: boolean | undefined;
  fold?: ListRowFold | undefined;
  describedAs?: string | undefined;
  unreadWords?: string | undefined;
  place?: VirtualRowPlace | undefined;
  placeKey?: string | undefined;
  drop?: ListRowDrop | undefined;
}): React.JSX.Element {
  const linkAddress = useLinkAddress(linkHref);
  const pressElement = useRef<HTMLButtonElement | null>(null);
  const rowElement = useRef<HTMLElement | null>(null);
  const pointed = useRef(false);
  const steadyPoint = useRef(onPoint);
  steadyPoint.current = onPoint;

  const point = (over: boolean) => {
    pointed.current = over;
    onPoint?.(over);
  };

  useEffect(
    () => () => {
      if (pointed.current) steadyPoint.current?.(false);
    },
    [],
  );

  const wordsRef = useCallback((element: HTMLDivElement | null) => {
    rowElement.current = element?.parentElement ?? null;
  }, []);

  const pressRef = useCallback(
    (element: HTMLButtonElement | null) => {
      pressElement.current = element;
      rowElement.current = element?.parentElement ?? null;
      ref?.(element);
      linkAddress(element);
    },
    [ref, linkAddress],
  );

  const titleId = useId();
  const leadId = useId();
  const metaId = useId();
  const describedId = useId();

  const foldKeys = (event: KeyboardEvent<HTMLElement>) => {
    if (fold === undefined) return;
    const asked = FOLD_KEY_OPENS.get(event.key);

    const every = event.altKey && fold.onOpenAll !== undefined;

    if (asked === undefined || (asked === fold.open && !every)) return;
    event.preventDefault();
    foldAsked(fold, asked, every);
  };

  const named = plainWords(title);

  const subject =
    menu?.subject ??
    (named === undefined
      ? undefined
      : { mark: leading, name: named, detail: plainWords(description) ?? plainWords(lead?.label) });

  const [foldHeld, setFoldHeld] = useState(false);

  const rowMenu = useRowMenu(menu === undefined ? undefined : { ...menu, subject }, {
    disabled,
    opener: onPress ? pressElement : undefined,
  });

  const offered = rowMenu.offered;
  const moreDrawn = offered && (more || onPress === undefined);
  const [titleMeasured, titleClipped] = useClipped(plainWords(title));
  useEffect(() => {
    onTitleClipped?.(titleClipped);
  }, [onTitleClipped, titleClipped]);
  const [descriptionMeasured, descriptionClipped] = useClipped(plainWords(description));
  const listDensity = useContext(ListDensityContext);

  const selecting = useContext(ListSelectionContext);
  const choosable = selecting !== undefined && selectKey !== undefined;
  const chosen = choosable && selecting.selected.has(selectKey);
  const boxed = choosable && selectBox && !disabled ? selecting : undefined;
  const [leadMeasured, leadClipped] = useClipped(plainWords(lead?.label));

  const heading = (
    <span
      ref={titleMeasured}
      id={moreDrawn || said(actions) || describedAs !== undefined ? titleId : undefined}
      className="ui-list-row-title"
      data-overflow={String(titleClipped)}
      data-lines={titleLines === LIST_ROW_TITLE_LINES.ONE ? undefined : titleLines}
    >
      {unread === true && unreadWords !== undefined ? (
        <VisuallyHidden>{unreadWords}</VisuallyHidden>
      ) : null}
      <ReplayWords masked={titleReplayMasked}>
        {onPress === undefined ? title : <InlineRefStillScope>{title}</InlineRefStillScope>}
      </ReplayWords>
    </span>
  );

  const endParts =
    said(meta) || chevron ? (
      <>
        {said(meta) ? (
          <span id={metaId} className="ui-list-row-meta">
            {meta}
          </span>
        ) : null}
        {chevron ? (
          <span className={CHEVRON_CLASS} aria-hidden="true">
            <ChevronRightIcon />
          </span>
        ) : null}
      </>
    ) : null;

  const end = endParts === null ? null : <span className={END_CLASS}>{endParts}</span>;

  const leadMark =
    lead === undefined ? null : (
      <span className={LEAD_CLASS[leadAt]} data-at={leadAt}>
        <span
          className="ui-list-row-lead-icon inline-flex flex-none text-muted-foreground [&>svg]:size-words-glyph"
          aria-hidden="true"
        >
          {lead.icon}
        </span>
        <span
          ref={leadMeasured}
          id={leadId}
          className="ui-list-row-lead-label min-w-0 overflow-hidden whitespace-nowrap"
          data-overflow={String(leadClipped)}
        >
          {lead.label}
        </span>
      </span>
    );

  const above = leadAt === LIST_ROW_LEAD.ABOVE && lead !== undefined;
  const firstLine = above ? leadMark : heading;

  const metaPlace =
    metaAt === LIST_ROW_META.TITLE &&
    titleLines === LIST_ROW_TITLE_LINES.ONE &&
    !said(description) &&
    lead === undefined &&
    !said(attachments)
      ? LIST_ROW_META.MIDDLE
      : metaAt;

  const namedBy =
    describedAs === undefined
      ? undefined
      : [
          above ? leadId : undefined,
          titleId,
          lead !== undefined && !above ? leadId : undefined,
          said(meta) ? metaId : undefined,
        ]
          .filter((each) => each !== undefined)
          .join(" ");

  const mark =
    checked === undefined ? (
      leading
    ) : (
      <ShadcnCheckbox
        checked={checked}
        tabIndex={-1}
        aria-hidden="true"
        onMouseDown={(event) => event.preventDefault()}
      />
    );

  const apart = metaPresses && metaPlace === LIST_ROW_META.MIDDLE && endParts !== null;

  const mainClass = apart ? MAIN_APART_CLASS : MAIN_CLASS;

  const pressFromEnd = (event: MouseEvent<HTMLElement>) => {
    const control = event.target instanceof Element ? event.target.closest(METADATA_CONTROL) : null;

    if (control !== null && event.currentTarget.contains(control)) return;
    pressElement.current?.click();
  };

  const face = (
    <>
      {said(mark) ? (
        <span
          className={tone === undefined ? LEADING_CLASS : LEADING_TONED_CLASS}
          aria-hidden={leadingControl && checked === undefined ? undefined : "true"}
        >
          {mark}
        </span>
      ) : null}
      <span className="ui-list-row-text col-[text] min-w-0">
        {said(attachments) ? (
          <span
            className="ui-list-row-attachments flex gap-ui-6 overflow-hidden"
            aria-hidden={attachmentsOpen ? undefined : "true"}
          >
            {attachments}
          </span>
        ) : null}
        {metaPlace === LIST_ROW_META.TITLE ? (
          <span className="ui-list-row-head">
            {firstLine}
            {end}
          </span>
        ) : (
          firstLine
        )}
        {above ? heading : null}
        {said(description) || (!above && lead !== undefined) ? (
          <span
            ref={descriptionMeasured}
            className="ui-list-row-description"
            data-overflow={String(descriptionClipped)}
            data-wrap={descriptionWraps ? "true" : undefined}
          >
            {above ? null : leadMark}
            {leadAt === LIST_ROW_LEAD.INLINE && lead !== undefined && said(description)
              ? LEAD_SEPARATOR
              : null}
            <ReplayWords masked={descriptionReplayMasked}>
              {onPress === undefined ? (
                description
              ) : (
                <InlineRefStillScope>{description}</InlineRefStillScope>
              )}
            </ReplayWords>
          </span>
        ) : null}
        {said(foot) ? (
          <span className="ui-list-row-description ui-list-row-foot">
            {onPress === undefined ? foot : <InlineRefStillScope>{foot}</InlineRefStillScope>}
          </span>
        ) : null}
        {metaPlace === LIST_ROW_META.LAST ? end : null}
      </span>
      {metaPlace === LIST_ROW_META.MIDDLE && !apart ? end : null}
    </>
  );

  const chord =
    shortcut === undefined || onPress === undefined ? null : (
      <span className="ui-list-row-shortcut inline-flex items-center" aria-hidden="true">
        {shortcut.chord}
      </span>
    );

  const press = onPress ? (
    <button
      ref={pressRef}
      type="button"
      className={apart ? MAIN_APART_BUTTON_CLASS : MAIN_BUTTON_CLASS}
      {...(checked === undefined ? {} : { role: "checkbox", "aria-checked": checked })}
      aria-current={current}
      aria-keyshortcuts={shortcut?.keys}
      aria-labelledby={namedBy}
      aria-describedby={describedAs === undefined ? undefined : describedId}
      aria-description={chosen && describedAs === undefined ? SELECTION_WORDS.SELECTED : undefined}
      disabled={disabled}
      onPointerEnter={onPoint === undefined ? undefined : () => point(true)}
      onPointerLeave={onPoint === undefined ? undefined : () => point(false)}
      tabIndex={tabbable === false ? -1 : undefined}
      {...(tabbable === undefined ? rovingItem() : {})}
      {...(choosable ? selectableRow(selectKey) : {})}
      {...middleOpensTab(
        onOpenInTab,
        keepFocus ? preventFocusMove : choosable ? holdRun : undefined,
      )}
      onClick={(event) => {
        if (rowMenu.open) rowMenu.close(false);

        if (choosable && selecting.press(selectKey, event)) return;

        if (!choosable) selecting?.passOver(event);
        onPress(event);
      }}
      onKeyDown={(event) => {
        foldKeys(event);
        onKeyDown?.(event);
      }}
    >
      {face}
    </button>
  ) : undefined;

  const row = (
    <>
      {fold === undefined ? null : (
        <button
          type="button"
          className={FOLD_CLASS}
          aria-label={fold.label}
          aria-expanded={fold.open}
          onClick={(event) => foldAsked(fold, !fold.open, event.altKey)}
          onFocus={(event) => setFoldHeld(event.currentTarget.matches(":focus-visible"))}
          onBlur={() => setFoldHeld(false)}
        >
          <span className="ui-disclosure-turn" data-open={fold.open}>
            <FoldChevronIcon />
          </span>
        </button>
      )}
      {press === undefined ? (
        hint === undefined ? (
          <div className={mainClass} aria-current={current}>
            {face}
          </div>
        ) : (
          <hint.Hint label={hint.label} row={rowElement}>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the words take the focus so the keyboard reaches the hint, as the pointer does. */}
            <div ref={wordsRef} className={mainClass} aria-current={current} tabIndex={0}>
              {face}
            </div>
          </hint.Hint>
        )
      ) : hint === undefined ? (
        press
      ) : (
        <hint.Hint label={hint.label} row={rowElement}>
          {press}
        </hint.Hint>
      )}
      {apart ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: a pointer's press on the metadata beside the row's press is the row's own, which the keyboard reaches on the press itself.
        // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard presses the row on its press, the metadata's own controls on themselves.
        <span className={END_APART_CLASS} onClick={pressFromEnd}>
          {endParts}
        </span>
      ) : null}
      {press === undefined || describedAs === undefined ? null : (
        <span id={describedId} hidden>
          {chosen ? `${SELECTION_WORDS.SELECTED}, ${describedAs}` : describedAs}
        </span>
      )}
      {said(actions) ? (
        // biome-ignore lint/a11y/useSemanticElements: a row's acts are presses on its thing, not a form's fields, so they are no `<fieldset>`.
        <div
          role="group"
          aria-labelledby={titleId}
          className="ui-list-row-actions row-1 flex items-center gap-ui-4"
        >
          {chord}
          {actions}
        </div>
      ) : chord === null ? null : (
        <div className="ui-list-row-actions row-1 flex items-center gap-ui-4">{chord}</div>
      )}
      {moreDrawn ? (
        <div className="ui-list-row-more row-1 flex items-center">
          {rowMenu.button({
            size:
              (density ?? listDensity) === LIST_DENSITY.REGULAR ? undefined : BUTTON_SIZE.COMPACT,
            describedBy: titleId,
          })}
        </div>
      ) : null}
    </>
  );

  const { ref: placeRef, motion, ...placed } = place ?? {};
  const opens = onPress !== undefined;

  const itemRef = useCallback(
    (element: HTMLLIElement | null) => {
      if (!opens) ref?.(element);
      placeRef?.(element);
    },
    [opens, ref, placeRef],
  );

  const actsOnHover =
    actionsAt === LIST_ROW_ACTIONS.HOVER || chord !== null || (moreDrawn && !said(actions));

  return (
    <>
      <PlacedItem
        id={id}
        {...placed}
        motion={motion}
        {...nestedItem(depth, nest)}
        ref={place === undefined ? (onPress ? undefined : ref) : itemRef}
        className={ROW_CLASS}
        data-meta={metaPlace === LIST_ROW_META.MIDDLE ? undefined : metaPlace}
        data-lead={above ? LIST_ROW_LEAD.ABOVE : undefined}
        data-leading-at={leadingAt === LIST_ROW_LEADING_AT.SIDE ? leadingAt : undefined}
        data-actions={actsOnHover ? LIST_ROW_ACTIONS.HOVER : undefined}
        data-current={current === undefined ? undefined : "true"}
        data-current-look={currentLook}
        data-selected={chosen ? "true" : undefined}
        data-select-box={
          boxed === undefined ? undefined : boxed.selected.size > 0 ? "shown" : "rest"
        }
        data-unread={unread === true ? "true" : undefined}
        data-muted={muted === true ? "true" : undefined}
        data-tone={tone}
        data-latent={latent ? "true" : undefined}
        data-density={density}
        data-ink={ink}
        data-menu-open={menuOpen || rowMenu.open ? "true" : undefined}
        data-depth={depth === 0 ? undefined : depth}
        data-lineage={lineage && depth > 0 ? "true" : undefined}
        data-opens={press === undefined ? undefined : "true"}
        data-acts={said(actions) || chord !== null ? "true" : undefined}
        data-more={moreDrawn ? "true" : undefined}
        data-fold={fold === undefined ? undefined : "true"}
        data-fold-held={foldHeld ? "true" : undefined}
        data-end={end === null ? undefined : "true"}
        data-end-apart={apart ? "true" : undefined}
        data-attachments={said(attachments) ? "true" : undefined}
        data-place-key={placeKey}
        {...rowDropProps(drop)}
        onKeyDown={rowMenu.onKeyDown}
        {...withContextMenu(rowMenu.doors, {})}
        style={{ ...place?.style, ...rowProperties(depth) }}
      >
        {lineage ? <LineageTree depth={depth} nest={nest} /> : null}
        {row}
        {boxed === undefined || selectKey === undefined ? null : (
          <SelectBox selectKey={selectKey} place={SELECT_BOX_PLACE.UNREAD_GUTTER} />
        )}
      </PlacedItem>
      {rowMenu.popup}
    </>
  );
}
