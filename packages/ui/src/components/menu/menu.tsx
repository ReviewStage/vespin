import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "../../cn.js";
import { isComposingKey } from "../../composing-key.js";
import { cssCustomProperties } from "../../css.js";
import { ReplayWords } from "../../session-replay-marks.js";
import { useDisclosure } from "../../use-disclosure.js";
import {
  askedStyleWidth,
  POPOVER_WIDTH,
  type PopoverWidth,
} from "../anchored-popover/anchored-popover.js";
import { CountFigure } from "../count-figure/count-figure.js";
import { iconPickerChoiceOf } from "../icon-picker/icon-picker.js";
import { OneLine } from "../one-line/one-line.js";
import { ROVING_STOP, rovingItem, useRovingKeys } from "../roving-keys/roving-keys.js";
import { SCROLL_SIZE, ScrollArea } from "../scroll-area/scroll-area.js";
import { SPINNER_SIZE, SpinnerRing } from "../spinner/spinner.js";
import { SwitchMark } from "../switch/switch.js";
import { hintedControlOf, Tooltip } from "../tooltip/hint.js";
import type { ContextMenuProps } from "./context-menu.js";
import {
  MENU_ALIGN,
  MENU_MARGIN,
  MENU_SIDE,
  type MenuAlign,
  place,
  type SeenRect,
  seenRect,
} from "./menu-place.js";
import { inNarrowRoom, MenuSheetFrame } from "./menu-sheet.js";
import { MenuGlyph } from "./menu-surface.js";
import { useSubmenuAim } from "./submenu-aim.js";
import { useTouchHold } from "./touch-hold.js";

export { MENU_ALIGN };

const MENU_GROW = {
  DOWN: "down",
  UP: "up",
} as const;

type MenuGrow = (typeof MENU_GROW)[keyof typeof MENU_GROW];

const MENU_INSET = 5;

const MENU_EDGE = 1;

const TYPING_REST_MS = 700;

export const MENU_ITEM_MARK = {
  CHECK: "check",
  SWITCH: "switch",
} as const;

export type MenuItemMark = (typeof MENU_ITEM_MARK)[keyof typeof MENU_ITEM_MARK];

export const MENU_DETAIL = {
  UNDER: "under",
  BESIDE: "beside",
  WRAPPED: "wrapped",
  CLAMPED: "clamped",
} as const;

export type MenuDetailPlace = (typeof MENU_DETAIL)[keyof typeof MENU_DETAIL];

export const MENU_HINT_SHOWN = {
  ALWAYS: "always",
  ON_HOVER: "on-hover",
} as const;

export type MenuHintShown = (typeof MENU_HINT_SHOWN)[keyof typeof MENU_HINT_SHOWN];

export const MENU_DROP = 4;

const MENU_ITEM =
  ':is([role="menuitem"], [role="menuitemcheckbox"]):not(:disabled, [aria-disabled="true"])';

export interface MenuPlacement {
  x: number;
  y: number;
  align: MenuAlign;
  grow?: MenuGrow;
  button?: ButtonBox;
}

export const MENU_KEEPS_CLEAR = { "data-menu-keeps-clear": "" } as const;

export type MenuKeyMatch = (event: React.KeyboardEvent) => boolean;

export interface MenuAction {
  label: string;
  key?: string | number | undefined;
  icon?: React.JSX.Element;
  detail?: string | undefined;
  tag?: React.ReactNode;
  tagWords?: string | undefined;
  detailPlace?: MenuDetailPlace | undefined;
  onSelect: () => void;
  onPoint?: (() => void) | undefined;
  danger?: boolean;
  hint?: React.ReactNode;
  hintShown?: MenuHintShown | undefined;
  markWords?: string | undefined;
  busy?: string | undefined;
  pressedBy?: MenuKeyMatch | undefined;
  disabled?: boolean;
  checked?: boolean | undefined;
  current?: boolean | undefined;
  count?: number | undefined;
  countWords?: string | undefined;
  mark?: MenuItemMark | undefined;
  opens?: boolean | undefined;
  stays?: boolean | undefined;
  row?: string | undefined;
  card?: React.ReactNode;
  replayMasked?: boolean | undefined;
  detailMasked?: boolean | undefined;
}

export interface SteeredMenuItem {
  id: string;
  highlighted: boolean;
  onHover: () => void;
  expanded?: boolean | undefined;
}

export interface MenuSubmenu {
  label: string;
  replayMasked?: boolean | undefined;
  detail?: string | undefined;
  detailMasked?: boolean | undefined;
  icon?: React.JSX.Element;
  items: readonly MenuAction[];
  hint?: React.ReactNode;
  pressedBy?: MenuKeyMatch | undefined;
}

export interface MenuPanelDoors {
  readonly back: () => void;
  readonly close: () => void;
  readonly entered: boolean;
}

export interface MenuPanel {
  label: string;
  replayMasked?: boolean | undefined;
  icon?: React.JSX.Element;
  hint?: React.ReactNode;
  pressedBy?: MenuKeyMatch | undefined;
  width?: number | PopoverWidth | undefined;
  panel: (doors: MenuPanelDoors) => React.ReactNode;
}

export interface MenuPage {
  label: string;
  replayMasked?: boolean | undefined;
  icon?: React.JSX.Element;
  groups: readonly (readonly MenuEntry[])[];
}

export type MenuEntry = MenuAction | MenuSubmenu | MenuPanel | MenuPage;

type FloatingEntry = Exclude<MenuEntry, MenuPage>;

function isPanel(entry: MenuEntry): entry is MenuPanel {
  return "panel" in entry;
}

function isPage(entry: MenuEntry): entry is MenuPage {
  return "groups" in entry;
}

function inlinePages(
  groups: readonly (readonly MenuEntry[])[],
): readonly (readonly FloatingEntry[])[] {
  const drawn: FloatingEntry[][] = [];

  for (const group of groups) {
    let run: FloatingEntry[] = [];

    for (const entry of group) {
      if (!isPage(entry)) {
        run.push(entry);
        continue;
      }

      if (run.length > 0) drawn.push(run);
      run = [];
      drawn.push(...inlinePages(entry.groups).map((each) => [...each]));
    }

    if (run.length > 0) drawn.push(run);
  }

  return drawn;
}

function entryKey(entry: MenuEntry): string | number {
  return "onSelect" in entry ? (entry.key ?? entry.label) : entry.label;
}

function groupKey(group: readonly MenuEntry[]): string | number | undefined {
  const first = group[0];

  return first === undefined ? undefined : entryKey(first);
}

export interface MenuSubject {
  readonly mark?: React.ReactNode;
  readonly name: string;
  readonly detail?: string | undefined;
}

export interface OpenMenu {
  placement: MenuPlacement;
  opener: HTMLElement;
}

export interface DrawnMenu extends OpenMenu {
  id: string;
  leaving: boolean;
  ref: (element: HTMLElement | null) => void;
}

const MENU_LAYER = {
  WINDOW: "window",
  DIALOG: "dialog",
} as const;

type MenuLayer = (typeof MENU_LAYER)[keyof typeof MENU_LAYER];

function layerOf(opener: HTMLElement): MenuLayer {
  return opener.closest('[aria-modal="true"]') === null ? MENU_LAYER.WINDOW : MENU_LAYER.DIALOG;
}

interface ButtonBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function spanOf(bounds: DOMRect): ButtonBox {
  return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom };
}

export function dropBelow(button: HTMLElement): MenuPlacement {
  const bounds = button.getBoundingClientRect();

  return {
    x: bounds.right,
    y: bounds.bottom + MENU_DROP,
    align: MENU_ALIGN.END,
    button: spanOf(bounds),
  };
}

export function dropBelowStart(button: HTMLElement): MenuPlacement {
  const bounds = button.getBoundingClientRect();

  return {
    x: bounds.left,
    y: bounds.bottom + MENU_DROP,
    align: MENU_ALIGN.START,
    button: spanOf(bounds),
  };
}

export function riseAbove(button: HTMLElement): MenuPlacement {
  const bounds = button.getBoundingClientRect();

  return {
    x: bounds.left,
    y: bounds.top - MENU_DROP,
    align: MENU_ALIGN.START,
    grow: MENU_GROW.UP,
    button: spanOf(bounds),
  };
}

export function riseAboveEnd(button: HTMLElement): MenuPlacement {
  const bounds = button.getBoundingClientRect();

  return {
    x: bounds.right,
    y: bounds.top - MENU_DROP,
    align: MENU_ALIGN.END,
    grow: MENU_GROW.UP,
    button: spanOf(bounds),
  };
}

export function atPointer(
  event: React.MouseEvent<HTMLElement>,
  place: (element: HTMLElement) => MenuPlacement = dropBelowStart,
): MenuPlacement {
  if (event.clientX === 0 && event.clientY === 0) return place(event.currentTarget);

  return { x: event.clientX, y: event.clientY, align: MENU_ALIGN.START };
}

export function opensMenu(event: React.KeyboardEvent): boolean {
  return event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");
}

export function useMenu(shown: boolean) {
  const [menu, setMenu] = useState<OpenMenu | undefined>(undefined);
  const [standing, setStanding] = useState(false);

  if (standing && !shown) setStanding(false);
  const { mounted, leaving, ref } = useDisclosure(standing);
  const opener = useRef<HTMLElement | null>(null);
  const id = useId();

  const close = useCallback((returnFocus: boolean) => {
    setStanding(false);

    if (returnFocus) opener.current?.focus();
  }, []);

  const show = useCallback((placement: MenuPlacement, element: HTMLElement) => {
    opener.current = element;
    setMenu({ placement, opener: element });
    setStanding(true);
  }, []);

  const drawn: DrawnMenu | undefined =
    mounted && menu !== undefined ? { ...menu, id, leaving, ref } : undefined;

  const trigger = (place: (button: HTMLElement) => MenuPlacement = dropBelow) => ({
    "aria-haspopup": "menu" as const,
    "aria-expanded": standing,
    "aria-controls": standing && drawn !== undefined ? id : undefined,
    onClick: (event: React.MouseEvent<HTMLElement>) => {
      if (standing) close(true);
      else show(place(event.currentTarget), event.currentTarget);
    },
  });

  const hold = useTouchHold();

  const contextMenu = (
    opener?: React.RefObject<HTMLElement | null>,
    place: (element: HTMLElement) => MenuPlacement = dropBelowStart,
  ): ContextMenuProps => ({
    "data-long-press": "",
    onContextMenu: (event) => {
      event.preventDefault();

      if (hold.held.current) return;

      if (hold.counting()) hold.claim();
      show(atPointer(event, place), opener?.current ?? event.currentTarget);
    },
    onPointerDown: (event) => {
      const element = event.currentTarget;
      hold.start(event, ({ x, y }) =>
        show({ x, y, align: MENU_ALIGN.START }, opener?.current ?? element),
      );
    },
    onTouchEnd: hold.touchEnd,
  });

  const keyMenu = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!opensMenu(event)) return;
    event.preventDefault();
    show(dropBelowStart(event.currentTarget), event.currentTarget);
  };

  return { open: standing ? menu : undefined, drawn, show, close, trigger, contextMenu, keyMenu };
}

function itemsOf(menu: HTMLElement): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>(MENU_ITEM)].filter(
    (item) => item.closest('[role="menu"]') === menu,
  );
}

function firstAvailable(menu: HTMLElement): HTMLElement | undefined {
  return itemsOf(menu).find(
    (item) => !item.matches(":disabled") && item.getAttribute("aria-disabled") !== "true",
  );
}

function keysDropped(now: Element | null): boolean {
  return (
    !(now instanceof HTMLElement) ||
    now === document.body ||
    !now.isConnected ||
    now.matches(":disabled")
  );
}

function keyedEntryOf(
  groups: readonly (readonly MenuEntry[])[],
  event: React.KeyboardEvent,
  menu: HTMLElement | null,
): FloatingEntry | undefined {
  const target = event.target instanceof Element ? event.target : null;

  if (menu === null || target?.closest('[role="menu"]') !== menu) return undefined;

  return groups
    .flat()
    .find(
      (entry): entry is FloatingEntry =>
        !isPage(entry) &&
        !("disabled" in entry && entry.disabled === true) &&
        entry.pressedBy?.(event) === true,
    );
}

function onItemCard(target: Node | null, menus: readonly (HTMLElement | null)[]): boolean {
  const seen = new Set<Node>();
  let on = target;

  while (on !== null && !seen.has(on)) {
    seen.add(on);
    const control = hintedControlOf(on) ?? iconPickerChoiceOf(on);

    if (control === undefined) return false;

    if (menus.some((menu) => menu?.contains(control) === true)) return true;
    on = control;
  }

  return false;
}

function ChevronIcon(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6s6 4.42 6 6-6 6-6 6" />
    </svg>
  );
}

function CheckIcon(): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path className="ui-menu-item-tick" d="M5 14 8.5 17.5 19 6.5" pathLength={1} />
    </svg>
  );
}

function countOf(action: MenuAction): React.ReactNode {
  if (action.count === undefined || action.count <= 0) return undefined;

  return (
    <span className="ui-menu-item-count">
      <CountFigure value={action.count} />
    </span>
  );
}

function itemHint(action: MenuAction): React.JSX.Element | null {
  const count = countOf(action);

  if (action.hint !== undefined && action.hintShown === MENU_HINT_SHOWN.ON_HOVER) {
    return (
      <span className="ui-menu-item-hint" data-shown={MENU_HINT_SHOWN.ON_HOVER}>
        {count === undefined ? null : <span className="ui-menu-item-hint-rest">{count}</span>}
        <span className="ui-menu-item-hint-hover">{action.hint}</span>
      </span>
    );
  }

  const shown = action.hint ?? count;

  return shown === undefined ? null : <span className="ui-menu-item-hint">{shown}</span>;
}

function ItemEnd({ action }: { action: MenuAction }): React.JSX.Element | null {
  const hint = itemHint(action);

  if (action.busy !== undefined) {
    return (
      <>
        {hint}
        <span className="ui-menu-item-end">
          <SpinnerRing size={SPINNER_SIZE.SMALL} />
        </span>
      </>
    );
  }

  if (action.mark === MENU_ITEM_MARK.SWITCH && action.checked !== undefined) {
    return (
      <>
        {hint}
        <span className="ui-menu-item-switch">
          <SwitchMark checked={action.checked} />
        </span>
      </>
    );
  }

  if (action.opens === true) {
    return (
      <>
        {hint}
        <span className="ui-menu-item-end">
          <ChevronIcon />
        </span>
      </>
    );
  }

  if (action.checked !== undefined) {
    return (
      <>
        {hint}
        <span className="ui-menu-item-end" data-check="">
          {action.checked ? <CheckIcon /> : null}
        </span>
      </>
    );
  }

  return hint;
}

function heardOf(action: MenuAction): string | undefined {
  const counted = action.count !== undefined && action.count > 0 ? action.countWords : undefined;

  if (
    action.detail === undefined &&
    action.markWords === undefined &&
    action.busy === undefined &&
    counted === undefined
  )
    return undefined;

  const after = [action.tagWords, action.detail, counted, action.markWords, action.busy].filter(
    (words) => words !== undefined,
  );

  return [action.label, ...after].join(", ");
}

function secondLine(action: MenuAction): boolean {
  return action.detail !== undefined && action.detailPlace !== MENU_DETAIL.BESIDE;
}

function ItemWords({
  masked,
  children,
}: {
  masked?: boolean | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  return <ReplayWords masked={masked}>{children}</ReplayWords>;
}

function ItemBody({
  action,
  column = true,
}: {
  action: MenuAction;
  column?: boolean;
}): React.JSX.Element {
  const beside = action.detailPlace === MENU_DETAIL.BESIDE;

  const tall =
    action.detail !== undefined &&
    (action.detailPlace === MENU_DETAIL.WRAPPED || action.detailPlace === MENU_DETAIL.CLAMPED);

  const glyph =
    column || action.icon !== undefined ? (
      <MenuGlyph masked={action.replayMasked} onFirstLine={tall}>
        {action.icon}
      </MenuGlyph>
    ) : null;

  if (action.detail === undefined) {
    return (
      <>
        {glyph}
        {action.tag === undefined ? (
          <OneLine className="ui-menu-item-label min-w-0 flex-1" words={action.label}>
            <ItemWords masked={action.replayMasked}>{action.label}</ItemWords>
          </OneLine>
        ) : (
          <span className="ui-menu-item-tagged flex min-w-0 flex-1 items-center gap-ui-8">
            <OneLine className="ui-menu-item-label min-w-0" words={action.label}>
              <ItemWords masked={action.replayMasked}>{action.label}</ItemWords>
            </OneLine>
            {action.tag}
          </span>
        )}
        <ItemEnd action={action} />
      </>
    );
  }

  const detailMasked = action.replayMasked === true || action.detailMasked === true;

  return (
    <>
      {glyph}
      <span
        className={cn(
          "ui-menu-item-copy flex min-w-0 flex-1",
          beside ? "flex-row items-baseline gap-ui-8" : "flex-col gap-px",
        )}
        data-place={beside ? MENU_DETAIL.BESIDE : undefined}
      >
        {action.tag === undefined || beside ? (
          <OneLine
            className={cn("ui-menu-item-label min-w-0", beside ? "flex-initial" : "flex-none")}
            words={action.label}
          >
            <ItemWords masked={action.replayMasked}>{action.label}</ItemWords>
          </OneLine>
        ) : (
          <span className="ui-menu-item-tagged flex min-w-0 flex-none items-center gap-ui-8">
            <OneLine className="ui-menu-item-label min-w-0" words={action.label}>
              <ItemWords masked={action.replayMasked}>{action.label}</ItemWords>
            </OneLine>
            {action.tag}
          </span>
        )}
        {action.detailPlace === MENU_DETAIL.WRAPPED ||
        action.detailPlace === MENU_DETAIL.CLAMPED ? (
          <span
            className={cn(
              "ui-menu-item-detail whitespace-normal",
              action.detailPlace === MENU_DETAIL.CLAMPED && "line-clamp-2",
            )}
          >
            <ItemWords masked={detailMasked}>{action.detail}</ItemWords>
          </span>
        ) : (
          <OneLine
            className={cn("ui-menu-item-detail", beside && "min-w-0 flex-[0_1000_auto]")}
            words={action.detail}
          >
            <ItemWords masked={detailMasked}>{action.detail}</ItemWords>
          </OneLine>
        )}
      </span>
      <ItemEnd action={action} />
    </>
  );
}

function Carded({
  action,
  children,
}: {
  action: MenuAction;
  children: React.JSX.Element;
}): React.JSX.Element {
  if (action.card === undefined) return children;

  return (
    <Tooltip label={action.label} card={action.card} cardBeside>
      {children}
    </Tooltip>
  );
}

type GroupLine<E extends MenuEntry> =
  | { readonly entry: E }
  | { readonly row: string; readonly actions: readonly MenuAction[] };

function groupLines<E extends MenuEntry>(group: readonly E[]): GroupLine<E>[] {
  const lines: GroupLine<E>[] = [];

  for (const entry of group) {
    const row = "onSelect" in entry ? entry.row : undefined;
    const last = lines.at(-1);

    if (row === undefined || !("onSelect" in entry)) lines.push({ entry });
    else if (last !== undefined && "row" in last && last.row === row)
      lines[lines.length - 1] = { row, actions: [...last.actions, entry] };
    else lines.push({ row, actions: [entry] });
  }

  return lines;
}

function ActionRow({
  row,
  actions,
  item,
}: {
  row: string;
  actions: readonly MenuAction[];
  item: (action: MenuAction) => React.ReactNode;
}): React.JSX.Element {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of a menu's items is ARIA's group within its menu, not a form's fieldset.
    <div role="group" aria-label={row} className="ui-menu-row">
      <span className="ui-menu-row-name" aria-hidden="true">
        <MenuGlyph>{null}</MenuGlyph>
        <OneLine className="ui-menu-item-label min-w-0 flex-1" words={row}>
          <ItemWords>{row}</ItemWords>
        </OneLine>
      </span>
      {actions.map(item)}
    </div>
  );
}

function RowFace({ action }: { action: MenuAction }): React.JSX.Element {
  if (action.icon !== undefined) return <MenuGlyph>{action.icon}</MenuGlyph>;

  return (
    <span className="tabular-nums">
      <ItemWords masked={action.replayMasked}>{action.detail ?? action.label}</ItemWords>
    </span>
  );
}

function itemMarks(action: MenuAction) {
  return {
    "data-danger": action.danger === true ? "true" : undefined,
    "data-rich": secondLine(action) ? "true" : undefined,
    "data-current": action.current === true ? "true" : undefined,
    "aria-current": action.current === true ? ("page" as const) : undefined,
  };
}

function MenuRow({
  label: _label,
  ...rest
}: React.ComponentPropsWithRef<"button"> & {
  label: string;
  [data: `data-${string}`]: string | number | undefined;
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className="ui-menu-item"
      {...rovingItem()}
      {...rest}
    />
  );
}

export function MenuItem({
  action,
  onChoose,
  steered,
  index,
  inRow = false,
}: {
  action: MenuAction;
  onChoose: () => void;
  steered?: SteeredMenuItem | undefined;
  index?: number | undefined;
  inRow?: boolean;
}): React.JSX.Element {
  const heard = heardOf(action);

  if (steered !== undefined) {
    return (
      <SteeredItem
        action={action}
        steered={steered}
        heard={heard}
        onChoose={onChoose}
        body={<ItemBody action={action} column={false} />}
      />
    );
  }

  const shared = {
    label: action.label,
    ...itemMarks(action),
    "data-index": index,
    "aria-disabled": action.disabled === true ? true : undefined,
    disabled: action.disabled,
    onPointerEnter: action.onPoint,
    onClick: onChoose,
  } as const;

  if (inRow) {
    return (
      <MenuRow {...shared} aria-label={heard ?? action.label} data-in-row="">
        <RowFace action={action} />
      </MenuRow>
    );
  }

  return (
    <Carded action={action}>
      <MenuRow
        {...shared}
        aria-label={heard}
        role={action.checked === undefined ? "menuitem" : "menuitemcheckbox"}
        aria-checked={action.checked}
      >
        <ItemBody action={action} />
      </MenuRow>
    </Carded>
  );
}

function SteeredItem({
  action,
  steered,
  heard,
  onChoose,
  body,
}: {
  action: MenuAction;
  steered: SteeredMenuItem;
  heard: string | undefined;
  onChoose: () => void;
  body: React.ReactNode;
}): React.JSX.Element {
  const off = action.disabled === true;
  const opens = action.opens === true;

  const shared = {
    type: "button",
    id: steered.id,
    "aria-label": heard,
    "aria-disabled": off ? "true" : undefined,
    tabIndex: -1,
    className: "ui-menu-item",
    "data-steered": "true",
    "data-highlighted": steered.highlighted ? "true" : undefined,
    ...itemMarks(action),
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
    onMouseMove: off ? undefined : steered.onHover,
    onClick: off ? undefined : onChoose,
  } as const;

  if (action.checked !== undefined) {
    return (
      <Carded action={action}>
        <button {...shared} role="switch" aria-checked={action.checked}>
          {body}
        </button>
      </Carded>
    );
  }

  return (
    <Carded action={action}>
      <button
        {...shared}
        aria-haspopup={opens ? "listbox" : undefined}
        aria-expanded={opens ? steered.expanded === true : undefined}
      >
        {body}
      </button>
    </Carded>
  );
}

const PANEL_ATTRIBUTE = "data-menu-panel";

const SUBMENU_ITEM_ATTRIBUTE = "data-menu-submenu";

function namedItemOf(
  menu: HTMLElement | null,
  attribute: typeof PANEL_ATTRIBUTE | typeof SUBMENU_ITEM_ATTRIBUTE,
  label: string,
): HTMLElement | undefined {
  if (menu === null) return undefined;

  return [...menu.querySelectorAll<HTMLElement>(`[${attribute}]`)].find(
    (item) => item.getAttribute(attribute) === label,
  );
}

const PANEL_CONTROL = 'button, [href], [tabindex]:not([tabindex="-1"])';

function focusIn(panel: HTMLElement): boolean {
  const focused = document.activeElement;

  if (focused === null) return false;

  return panel.contains(focused) || panel.contains(iconPickerChoiceOf(focused) ?? null);
}

function focusInto(panel: HTMLElement): void {
  if (focusIn(panel)) return;

  const start =
    panel.querySelector<HTMLElement>('input:not([type="hidden"]), textarea') ??
    panel.querySelector<HTMLElement>(PANEL_CONTROL) ??
    panel;

  start.focus({ preventScroll: true });
}

function leftLeaves(target: EventTarget): boolean {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    return target.value === "";
  }

  return !(target instanceof HTMLElement && target.isContentEditable);
}

interface PanelPlace {
  left: number;
  top: number;
}

function panelPlace(
  item: DOMRect,
  menu: DOMRect,
  size: { width: number; height: number },
  seen: SeenRect,
): PanelPlace {
  const right = seen.x + seen.width - MENU_MARGIN;
  const bottom = seen.y + seen.height - MENU_MARGIN;
  const after = menu.right + MENU_DROP;
  const before = menu.left - MENU_DROP - size.width;
  const x = after + size.width <= right || before < seen.x + MENU_MARGIN ? after : before;
  const inset = MENU_INSET + MENU_EDGE;
  const down = item.top - inset;
  const y = down + size.height <= bottom ? down : item.bottom + inset - size.height;

  return {
    left: Math.max(seen.x + MENU_MARGIN, Math.min(x, right - size.width)),
    top: Math.max(seen.y + MENU_MARGIN, Math.min(y, bottom - size.height)),
  };
}

const PANEL_LAYER =
  "ui-menu-panel fixed isolate z-menu data-[layer=dialog]:z-menu-over-dialog data-[leaving=true]:pointer-events-none data-[leaving=true]:animate-menu-leave";

function windowChord(event: React.KeyboardEvent): boolean {
  return (event.metaKey || event.ctrlKey) && !event.defaultPrevented;
}

function MenuPanelLayer({
  entry,
  id,
  menu,
  opener,
  layer,
  seen,
  leaving,
  surface,
  entered,
  onBack,
  onClose,
}: {
  entry: MenuPanel;
  id: string;
  menu: HTMLElement | null;
  opener: HTMLElement;
  layer: MenuLayer;
  seen: SeenRect;
  leaving: boolean;
  surface: React.RefObject<HTMLDivElement | null>;
  entered: boolean;
  onBack: () => void;
  onClose: (returnFocus: boolean) => void;
}): React.ReactPortal {
  const box = useRef<HTMLDivElement | null>(null);
  const [place, setPlace] = useState<PanelPlace | undefined>(undefined);

  const drawn = useCallback(
    (node: HTMLDivElement) => {
      box.current = node;
      surface.current = node;

      return () => {
        if (surface.current === node) surface.current = null;
      };
    },
    [surface],
  );

  useLayoutEffect(() => {
    const panel = box.current;

    if (panel === null || menu === null) return undefined;

    const measure = () => {
      const item = namedItemOf(menu, PANEL_ATTRIBUTE, entry.label);

      if (item === undefined) return;
      const { width, height } = panel.getBoundingClientRect();

      const next = panelPlace(
        item.getBoundingClientRect(),
        menu.getBoundingClientRect(),
        { width, height },
        seen,
      );

      setPlace((last) => (last?.left === next.left && last.top === next.top ? last : next));
    };

    measure();

    if (!("ResizeObserver" in globalThis)) return undefined;
    const resized = new ResizeObserver(measure);
    resized.observe(panel);
    resized.observe(menu);

    return () => resized.disconnect();
  }, [menu, entry.label, seen]);
  const [enteredFirst] = useState(entered);
  useEffect(() => {
    if (enteredFirst && box.current !== null) focusInto(box.current);
  }, [enteredFirst]);

  const doors = useMemo(
    () => ({ back: onBack, close: () => onClose(true), entered: enteredFirst }),
    [onBack, onClose, enteredFirst],
  );

  return createPortal(
    // biome-ignore lint/a11y/useSemanticElements: a panel beside its menu holds a list and its search, not a form's fields, so it is no `<fieldset>`.
    <div
      ref={drawn}
      id={id}
      role="group"
      aria-label={entry.label}
      className={PANEL_LAYER}
      data-layer={layer}
      data-leaving={leaving ? "true" : undefined}
      inert={leaving}
      style={{
        left: place?.left ?? 0,
        top: place?.top ?? 0,
        width: askedStyleWidth(entry.width ?? POPOVER_WIDTH.REGULAR),
        ...cssCustomProperties({ "--ui-popover-room": `${seen.height - 2 * MENU_MARGIN}px` }),
      }}
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch" && box.current !== null) focusInto(box.current);
      }}
      onKeyDown={(event) => {
        if (!windowChord(event)) event.stopPropagation();

        if (event.defaultPrevented || isComposingKey(event)) return;

        if (event.key !== "Escape" && !(event.key === "ArrowLeft" && leftLeaves(event.target))) {
          return;
        }

        event.preventDefault();
        onBack();
      }}
      onBlur={(event) => {
        const left = event.relatedTarget;

        if (leaving || !(left instanceof Node)) return;

        if (box.current?.contains(left) || menu?.contains(left) || opener.contains(left)) return;

        if (onItemCard(left, [menu, box.current])) return;
        onClose(false);
      }}
    >
      {entry.panel(doors)}
    </div>,
    document.body,
  );
}

interface MenuProps {
  label: string;
  menu: DrawnMenu;
  subject?: MenuSubject | undefined;
  heading?: React.ReactNode;
  footer?: React.ReactNode;
  groups: readonly (readonly MenuEntry[])[];
  openOnChecked?: boolean;
  openOn?: string | undefined;
  onClose: (returnFocus: boolean) => void;
}

function focusRow(row: HTMLElement | null | undefined): void {
  if (row === null || row === undefined) return;
  row.focus({ preventScroll: true });

  if ("scrollIntoView" in row) row.scrollIntoView({ block: "nearest" });
}

interface MenuSurfaces {
  readonly root: React.RefObject<HTMLDivElement | null>;
  readonly submenu: React.RefObject<HTMLDivElement | null>;
  readonly panel: React.RefObject<HTMLDivElement | null>;
}

interface MenuGlow {
  readonly top: number;
  readonly height: number;
  readonly danger: boolean;
}

interface OpenedEntry {
  readonly label: string;
  readonly focus: boolean;
}

interface LevelProps {
  id: string;
  label: string;
  groups: readonly (readonly FloatingEntry[])[];
  menu: DrawnMenu;
  seen: SeenRect;
  surfaces: MenuSurfaces;
  openOnChecked?: boolean;
  openOn?: string | undefined;
  focusFirst: boolean;
  onChoose: (action: MenuAction) => void;
  onClose: (returnFocus: boolean) => void;
  onBack?: (() => void) | undefined;
}

function MenuLevel({
  id,
  label,
  groups,
  menu,
  seen,
  surfaces,
  openOnChecked = false,
  openOn,
  focusFirst,
  onChoose,
  onClose,
  onBack,
}: LevelProps): React.JSX.Element {
  const { placement, opener } = menu;
  const uid = useId();
  const list = useRef<HTMLDivElement | null>(null);
  const [glow, setGlow] = useState<MenuGlow | null>(null);
  const [sub, setSub] = useState<OpenedEntry | null>(null);
  const typed = useRef({ text: "", at: 0 });
  const entries = groups.flat();
  const opened = sub === null ? undefined : entries.find((entry) => entry.label === sub.label);
  const panel = opened !== undefined && isPanel(opened) ? opened : undefined;

  const aim = useSubmenuAim(
    panel === undefined ? surfaces.submenu : surfaces.panel,
    opened !== undefined,
  );

  const nested = onBack !== undefined;

  useEffect(() => {
    const level = list.current;

    if (level === null) return;

    const checked = openOnChecked
      ? itemsOf(level).find((item) => item.getAttribute("aria-checked") === "true")
      : undefined;

    if (checked !== undefined) focusRow(checked);
    else if (focusFirst) focusRow(itemsOf(level)[0] ?? level);
    else if (!nested) level.focus({ preventScroll: true });
  }, [placement, openOnChecked, focusFirst, nested]);

  useEffect(() => {
    setSub(openOn === undefined ? null : { label: openOn, focus: true });
  }, [placement, openOn]);

  useEffect(() => {
    if (list.current === null || !keysDropped(document.activeElement)) return;
    (itemsOf(list.current)[0] ?? list.current).focus({ preventScroll: true });
  });

  const rowOf = (name: string) =>
    namedItemOf(list.current, PANEL_ATTRIBUTE, name) ??
    namedItemOf(list.current, SUBMENU_ITEM_ATTRIBUTE, name);

  const openSub = (name: string) => {
    setSub({ label: name, focus: true });

    if (sub?.label !== name) return;

    if (panel !== undefined && surfaces.panel.current !== null) focusInto(surfaces.panel.current);
    else if (surfaces.submenu.current !== null) focusRow(itemsOf(surfaces.submenu.current)[0]);
  };

  const back = useCallback((name: string) => {
    setSub(null);
    focusRow(
      namedItemOf(list.current, PANEL_ATTRIBUTE, name) ??
        namedItemOf(list.current, SUBMENU_ITEM_ATTRIBUTE, name),
    );
  }, []);

  const openedLabel = opened?.label;

  const stepBack = useCallback(() => {
    if (openedLabel !== undefined) back(openedLabel);
  }, [back, openedLabel]);

  const activate = (entry: FloatingEntry | undefined) => {
    if (entry === undefined) return;

    if (!("onSelect" in entry)) openSub(entry.label);
    else if (entry.disabled !== true) onChoose(entry);
  };

  const typeahead = (key: string, rows: readonly HTMLElement[]) => {
    const now = Date.now();
    typed.current = {
      text: now - typed.current.at > TYPING_REST_MS ? key : typed.current.text + key,
      at: now,
    };
    const q = typed.current.text.toLowerCase();
    const at = rows.findIndex((row) => row === document.activeElement);
    const from = q.length === 1 ? at + 1 : Math.max(at, 0);

    focusRow(
      [...rows.slice(from), ...rows.slice(0, from)].find((row) =>
        entries[Number(row.dataset.index)]?.label.toLowerCase().startsWith(q),
      ),
    );
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (list.current === null || isComposingKey(event)) return;

    if (!(event.target instanceof Node) || !list.current.contains(event.target)) return;
    const rows = itemsOf(list.current);
    const at = rows.findIndex((row) => row === document.activeElement);
    const entry = entries[Number(rows[at]?.dataset.index)];

    const stop = () => {
      event.preventDefault();
      event.stopPropagation();
    };

    const go = (i: number) => {
      stop();
      setSub(null);
      focusRow(rows[(i + rows.length) % rows.length]);
    };

    if (event.key === "Escape") {
      stop();

      if (onBack === undefined) onClose(true);
      else onBack();

      return;
    }

    if (event.key === "Tab") {
      event.stopPropagation();
      onClose(true);

      return;
    }

    const keyed = keyedEntryOf(groups, event, list.current);

    if (keyed !== undefined) {
      stop();
      activate(keyed);

      return;
    }

    if (event.metaKey || event.ctrlKey || event.altKey) return;

    switch (event.key) {
      case "ArrowDown":
        return go(at + 1);
      case "ArrowUp":
        return go(at < 0 ? -1 : at - 1);
      case "Home":
      case "PageUp":
        return go(0);
      case "End":
      case "PageDown":
        return go(-1);
      case "ArrowRight":
        if (entry === undefined || "onSelect" in entry) return;
        stop();
        openSub(entry.label);

        return;
      case "ArrowLeft":
        if (onBack === undefined) return;
        stop();
        onBack();

        return;
      case "Enter":
      case " ":
        stop();

        if (event.key === " " && Date.now() - typed.current.at < TYPING_REST_MS) {
          return typeahead(" ", rows);
        }

        return activate(entry);
      default:
        if (event.key.length !== 1) return;
        stop();
        typeahead(event.key, rows);
    }
  };

  const onFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    const row = event.target;

    if (row.parentElement !== list.current) return setGlow(null);
    setGlow({
      top: row.offsetTop,
      height: row.offsetHeight,
      danger: row.hasAttribute("data-danger"),
    });
  };

  const onBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    const to = event.relatedTarget;

    if (!(to instanceof HTMLElement) || to.parentElement !== list.current) setGlow(null);
  };

  const rest = () => {
    if (list.current?.contains(document.activeElement) && document.activeElement !== list.current) {
      list.current.focus({ preventScroll: true });
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const row = event.target instanceof Element ? event.target.closest(".ui-menu-item") : null;

    if (!(row instanceof HTMLElement) || !event.currentTarget.contains(row)) return;

    if (!row.matches(MENU_ITEM)) return rest();

    if (document.activeElement !== row) row.focus({ preventScroll: true });
  };

  const onPointerOver = (event: React.PointerEvent<HTMLDivElement>) => {
    const row = event.target instanceof Element ? event.target.closest(MENU_ITEM) : null;

    if (!(row instanceof HTMLElement) || row.closest('[role="menu"]') !== list.current) return;
    const submenuOf = row.getAttribute(SUBMENU_ITEM_ATTRIBUTE);
    const opens = row.getAttribute(PANEL_ATTRIBUTE) ?? submenuOf;

    if (opens !== null && event.pointerType === "touch") return;
    aim(
      () => {
        if (surfaces.panel.current?.contains(document.activeElement)) row.focus();

        if (opens !== openedLabel) {
          setSub(opens === null ? null : { label: opens, focus: false });
        }
      },
      submenuOf === null ? undefined : row,
    );
  };

  const line = (entry: FloatingEntry, inRow = false) => {
    const isOpen = entry === opened;

    if ("onSelect" in entry) {
      return (
        <MenuItem
          key={entryKey(entry)}
          action={entry}
          index={entries.indexOf(entry)}
          inRow={inRow}
          onChoose={() => activate(entry)}
        />
      );
    }

    return (
      <MenuRow
        key={entry.label}
        label={entry.label}
        data-index={entries.indexOf(entry)}
        data-open={isOpen ? "true" : undefined}
        data-popup-open={isOpen ? "" : undefined}
        aria-haspopup={isPanel(entry) ? "dialog" : "menu"}
        aria-expanded={isOpen}
        aria-controls={isOpen ? `${uid}-sub` : undefined}
        {...{ [isPanel(entry) ? PANEL_ATTRIBUTE : SUBMENU_ITEM_ATTRIBUTE]: entry.label }}
        onClick={() => activate(entry)}
      >
        <ItemBody
          action={{
            ...entry,
            detailPlace: MENU_DETAIL.BESIDE,
            opens: true,
            onSelect: () => undefined,
          }}
        />
      </MenuRow>
    );
  };

  return (
    <>
      <div
        ref={list}
        id={id}
        className="ui-menu-list"
        role="menu"
        aria-orientation="vertical"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
        onPointerMove={onPointerMove}
        onPointerOver={onPointerOver}
        onPointerLeave={rest}
      >
        {glow === null ? null : (
          <span
            className="ui-menu-glow"
            aria-hidden="true"
            data-danger={glow.danger ? "true" : undefined}
            style={{ transform: `translateY(${glow.top}px)`, height: glow.height }}
          />
        )}
        {groups.map((group, index) => (
          <Fragment key={groupKey(group)}>
            {index > 0 ? <hr className="ui-menu-rule" /> : null}
            {groupLines(group).map((each) =>
              "row" in each ? (
                <ActionRow
                  key={each.row}
                  row={each.row}
                  actions={each.actions}
                  item={(action) => line(action, true)}
                />
              ) : (
                line(each.entry)
              ),
            )}
          </Fragment>
        ))}
      </div>
      {sub === null || opened === undefined || !("items" in opened) ? null : (
        <SubMenu
          key={opened.label}
          id={`${uid}-sub`}
          label={opened.label}
          groups={[opened.items]}
          menu={menu}
          seen={seen}
          surfaces={surfaces}
          row={() => rowOf(opened.label)}
          focusFirst={sub.focus}
          onBack={stepBack}
          onChoose={onChoose}
          onClose={onClose}
        />
      )}
      {sub === null || panel === undefined ? null : (
        <MenuPanelLayer
          key={panel.label}
          entry={panel}
          id={`${uid}-sub`}
          menu={surfaces.root.current}
          opener={opener}
          layer={layerOf(opener)}
          seen={seen}
          leaving={false}
          surface={surfaces.panel}
          entered={sub.focus}
          onBack={stepBack}
          onClose={onClose}
        />
      )}
    </>
  );
}

function SubMenu({
  row,
  ...level
}: LevelProps & { row: () => HTMLElement | undefined }): React.ReactPortal {
  const { seen, surfaces, menu } = level;
  const { submenu } = surfaces;
  const beside = useRef(row);
  beside.current = row;

  useLayoutEffect(() => {
    const el = submenu.current;
    const r = beside.current()?.getBoundingClientRect();

    if (el === null || r === undefined) return;
    place(
      el,
      new DOMRect(
        r.left - MENU_INSET,
        r.top - MENU_INSET,
        r.width + 2 * MENU_INSET,
        r.height + 2 * MENU_INSET,
      ),
      MENU_SIDE.RIGHT,
      MENU_ALIGN.START,
      MENU_DROP,
      seen,
    );
  }, [submenu, seen]);

  return createPortal(
    <div ref={submenu} className="ui-menu" data-layer={layerOf(menu.opener)}>
      <MenuLevel {...level} />
    </div>,
    document.body,
  );
}

function FloatingMenu({
  label,
  menu,
  heading,
  footer,
  groups,
  openOnChecked = false,
  openOn,
  onClose,
}: Omit<MenuProps, "groups"> & {
  groups: readonly (readonly FloatingEntry[])[];
}): React.JSX.Element {
  const { id, placement, opener, ref: hold } = menu;
  const root = useRef<HTMLDivElement | null>(null);
  const submenu = useRef<HTMLDivElement | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const surfaces = useMemo(() => ({ root, submenu, panel }), []);
  const seen = useMemo(() => seenRect(), [placement]);

  const drawn = useCallback(
    (node: HTMLDivElement | null) => {
      root.current = node;
      hold(node);
    },
    [hold],
  );

  useLayoutEffect(() => {
    const el = root.current;

    if (el === null) return undefined;
    const { x, y, button, align, grow } = placement;
    const up = grow === MENU_GROW.UP;

    const at =
      button === undefined
        ? new DOMRect(x, y, 0, 0)
        : new DOMRect(
            button.left,
            button.top,
            button.right - button.left,
            button.bottom - button.top,
          );

    const update = () =>
      place(
        el,
        at,
        up ? MENU_SIDE.TOP : MENU_SIDE.BOTTOM,
        align,
        button === undefined ? 0 : MENU_DROP,
        seen,
      );

    update();

    if (!("ResizeObserver" in globalThis)) return undefined;
    const resized = new ResizeObserver(update);
    resized.observe(el);

    return () => resized.disconnect();
  }, [placement, seen]);

  useEffect(() => {
    const pressed = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      const own = [root.current, submenu.current, panel.current];

      if (own.some((surface) => surface?.contains(target) === true)) return;

      if (onItemCard(target, own)) return;

      if (opener.contains(target) && (togglesItself(opener) || secondaryPress(event))) return;

      if (!secondaryPress(event)) swallowNextClick();
      onClose(false);
    };

    const leave = () => onClose(false);

    const away = () => {
      if (panel.current === null) onClose(false);
    };

    document.addEventListener("pointerdown", pressed, true);
    window.addEventListener("blur", away);
    window.addEventListener("resize", leave);

    return () => {
      document.removeEventListener("pointerdown", pressed, true);
      window.removeEventListener("blur", away);
      window.removeEventListener("resize", leave);
    };
  }, [onClose, opener]);

  const choose = (action: MenuAction) => {
    if (action.stays !== true) onClose(true);
    action.onSelect();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the panel only keeps the browser's own menu off this one; its rows hold the acts.
    <div
      ref={drawn}
      className="ui-menu"
      data-layer={layerOf(opener)}
      data-still={openOn === undefined ? undefined : "true"}
      onMouseDown={(event) => {
        if (event.target instanceof Node && event.currentTarget.contains(event.target)) {
          event.preventDefault();
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {heading === undefined ? null : <div className="ui-menu-heading">{heading}</div>}
      <MenuLevel
        id={id}
        label={label}
        groups={groups}
        menu={menu}
        seen={seen}
        surfaces={surfaces}
        openOnChecked={openOnChecked}
        openOn={openOn}
        focusFirst={placement.button !== undefined}
        onChoose={choose}
        onClose={onClose}
      />
      {footer === undefined ? null : (
        <>
          <hr className="ui-menu-rule" />
          <div className="ui-menu-footer">{footer}</div>
        </>
      )}
    </div>
  );
}

function togglesItself(opener: HTMLElement): boolean {
  return opener.hasAttribute("aria-haspopup");
}

function secondaryPress(event: PointerEvent): boolean {
  return event.button === 2 || (event.button === 0 && event.ctrlKey);
}

function swallowNextClick(): void {
  const swallow = (event: MouseEvent) => {
    if (event.detail === 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    stop();
  };

  const stop = () => {
    window.removeEventListener("click", swallow, true);
    window.removeEventListener("pointercancel", stop, true);
    window.removeEventListener("pointerdown", stop, true);
  };

  window.addEventListener("click", swallow, true);
  window.addEventListener("pointercancel", stop, true);
  window.addEventListener("pointerdown", stop, true);
}

function startOf(list: HTMLElement, onChecked: boolean): HTMLElement | undefined {
  const items = itemsOf(list);

  const checked = onChecked
    ? items.find((item) => item.getAttribute("aria-checked") === "true")
    : undefined;

  return checked ?? items[0];
}

const SUBMENU_ATTRIBUTE = "data-submenu";

function SheetItem({
  action,
  submenu,
  onChoose,
  inRow = false,
}: {
  action: MenuAction;
  submenu?: string | undefined;
  onChoose: () => void;
  inRow?: boolean;
}): React.JSX.Element {
  const heard = heardOf(action);

  const shared = {
    type: "button",
    "aria-label": heard,
    disabled: action.disabled,
    className: "ui-menu-item",
    ...itemMarks(action),
    [SUBMENU_ATTRIBUTE]: submenu,
    ...rovingItem(),
    onClick: onChoose,
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (submenu === undefined || event.key !== "ArrowRight") return;
      event.preventDefault();
      onChoose();
    },
  } as const;

  if (inRow) {
    return (
      <button {...shared} role="menuitem" aria-label={heard ?? action.label} data-in-row="">
        <RowFace action={action} />
      </button>
    );
  }

  const body = <ItemBody action={{ ...action, hint: undefined }} />;

  if (action.checked !== undefined) {
    return (
      <Carded action={action}>
        <button {...shared} role="menuitemcheckbox" aria-checked={action.checked}>
          {body}
        </button>
      </Carded>
    );
  }

  return (
    <Carded action={action}>
      <button
        {...shared}
        role="menuitem"
        aria-haspopup={submenu === undefined ? undefined : "menu"}
      >
        {body}
      </button>
    </Carded>
  );
}

function SheetRows({
  groups,
  onChoose,
  onOpen,
}: {
  groups: readonly (readonly MenuEntry[])[];
  onChoose: (action: MenuAction) => void;
  onOpen: (label: string) => void;
}): React.JSX.Element {
  return (
    <>
      {groups.map((group, index) => (
        <Fragment key={groupKey(group)}>
          {index > 0 ? <hr className="ui-menu-rule" /> : null}
          {groupLines(group).map((line) => {
            if ("row" in line) {
              return (
                <ActionRow
                  key={line.row}
                  row={line.row}
                  actions={line.actions}
                  item={(action) => (
                    <SheetItem
                      key={entryKey(action)}
                      action={action}
                      inRow
                      onChoose={() => onChoose(action)}
                    />
                  )}
                />
              );
            }

            const { entry } = line;

            return !("onSelect" in entry) ? (
              <SheetItem
                key={entry.label}
                action={{
                  ...entry,
                  detailPlace: MENU_DETAIL.BESIDE,
                  opens: true,
                  onSelect: () => undefined,
                }}
                submenu={entry.label}
                onChoose={() => onOpen(entry.label)}
              />
            ) : (
              <SheetItem key={entryKey(entry)} action={entry} onChoose={() => onChoose(entry)} />
            );
          })}
        </Fragment>
      ))}
    </>
  );
}

function SheetPanel({
  entry,
  onBack,
  onClose,
}: {
  entry: MenuPanel;
  onBack: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (box.current !== null) focusInto(box.current);
  }, []);

  return (
    // biome-ignore lint/a11y/useSemanticElements: a panel beside its menu holds a list and its search, not a form's fields, so it is no `<fieldset>`.
    <div
      ref={box}
      role="group"
      aria-label={entry.label}
      className="ui-menu-sheet-panel flex min-h-0 flex-col"
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.key !== "ArrowLeft" || !leftLeaves(event.target)) {
          return;
        }

        event.preventDefault();
        onBack();
      }}
    >
      {entry.panel({ back: onBack, close: onClose, entered: true })}
    </div>
  );
}

function openedOn(openOn: string | undefined): readonly string[] {
  return openOn === undefined ? [] : [openOn];
}

interface SheetPage {
  readonly page: MenuSubmenu | MenuPanel | MenuPage | undefined;
  readonly rows: readonly (readonly MenuEntry[])[];
  readonly above: string | undefined;
}

function sheetPage(
  groups: readonly (readonly MenuEntry[])[],
  opened: readonly string[],
): SheetPage {
  let standing: SheetPage = { page: undefined, rows: groups, above: undefined };

  for (const label of opened) {
    const { page, rows } = standing;

    if (page !== undefined && isPanel(page)) break;

    const next = rows
      .flat()
      .find(
        (entry): entry is MenuSubmenu | MenuPanel | MenuPage =>
          !("onSelect" in entry) && entry.label === label,
      );

    if (next === undefined) break;
    const nextRows = isPanel(next) ? [] : isPage(next) ? next.groups : [next.items];
    standing = { page: next, rows: nextRows, above: page?.label };
  }

  return standing;
}

function MenuSheet({
  label,
  menu,
  subject,
  heading,
  footer,
  groups,
  openOnChecked = false,
  openOn,
  onClose,
}: MenuProps): React.JSX.Element {
  const { id, opener, leaving, ref: hold } = menu;
  const [opened, setOpened] = useState<readonly string[]>(openedOn(openOn));
  const { page, rows, above } = sheetPage(groups, opened);

  const backTo = useRef<string | undefined>(undefined);
  const [wasLeaving, setWasLeaving] = useState(leaving);

  if (wasLeaving !== leaving) {
    setWasLeaving(leaving);

    if (!leaving) setOpened(openedOn(openOn));
  }

  const roving = useRovingKeys<HTMLDivElement>({ stop: ROVING_STOP.NONE });
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const start = useRef<HTMLElement | null>(null);
  const away = () => onClose(false);

  const listed = useCallback(
    (node: HTMLDivElement | null) => {
      setList(node);
      roving.ref(node);
      start.current = node === null ? null : (startOf(node, openOnChecked) ?? null);
    },
    [roving.ref, openOnChecked],
  );

  useEffect(() => {
    if (list === null || leaving) return;

    const back =
      backTo.current === undefined
        ? undefined
        : [...list.querySelectorAll<HTMLElement>(`[${SUBMENU_ATTRIBUTE}]`)].find(
            (row) => row.getAttribute(SUBMENU_ATTRIBUTE) === backTo.current,
          );

    backTo.current = undefined;
    (back ?? startOf(list, openOnChecked && opened.length === 0))?.focus({ preventScroll: true });
  }, [list, opened, leaving, openOnChecked]);

  useEffect(() => {
    if (list === null || leaving || !keysDropped(document.activeElement)) return;
    (firstAvailable(list) ?? list.closest<HTMLElement>(".ui-dialog"))?.focus({
      preventScroll: true,
    });
  });

  const back = () => {
    backTo.current = page?.label;
    setOpened((standing) => standing.slice(0, -1));
  };

  const open = (label: string) => setOpened((standing) => [...standing, label]);

  const choose = (action: MenuAction) => {
    if (action.stays !== true) onClose(true);
    action.onSelect();
  };

  const keyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (page !== undefined && event.key === "ArrowLeft") {
      event.preventDefault();
      back();

      return;
    }

    roving.onKeyDown(event);
  };

  const title = subject?.name ?? label;
  const name = page?.label ?? title;
  const backName = above ?? title;
  const detail = page === undefined ? subject?.detail : backName;

  return (
    <MenuSheetFrame
      open={!leaving}
      opener={opener}
      initialFocus={start}
      hold={hold}
      name={name}
      detail={detail}
      mark={subject?.mark}
      back={page === undefined ? undefined : { label: backName, onBack: back }}
      onAway={away}
    >
      {page !== undefined && isPanel(page) ? (
        <SheetPanel key={page.label} entry={page} onBack={back} onClose={() => onClose(true)} />
      ) : (
        <ScrollArea size={SCROLL_SIZE.CONTENT}>
          <div
            ref={listed}
            id={id}
            role="menu"
            aria-label={page?.label ?? label}
            className="ui-menu-sheet-rows"
            data-roving={roving["data-roving"]}
            onKeyDown={keyDown}
            onFocus={roving.onFocus}
          >
            {page === undefined ? (
              <>
                {heading === undefined ? null : (
                  <div className="ui-menu-heading" role="none">
                    {heading}
                  </div>
                )}
                <SheetRows groups={groups} onChoose={choose} onOpen={open} />
                {footer === undefined ? null : (
                  <div className="ui-menu-footer" role="none">
                    {footer}
                  </div>
                )}
              </>
            ) : (
              <SheetRows groups={rows} onChoose={choose} onOpen={open} />
            )}
          </div>
        </ScrollArea>
      )}
    </MenuSheetFrame>
  );
}

export function Menu(props: MenuProps): React.ReactPortal {
  const { placement, leaving } = props.menu;
  const sheet = useMemo(() => inNarrowRoom(), [placement]);

  return createPortal(
    sheet ? (
      <MenuSheet {...props} />
    ) : leaving ? null : (
      <FloatingMenu {...props} groups={inlinePages(props.groups)} />
    ),
    document.body,
  );
}
