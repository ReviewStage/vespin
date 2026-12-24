import {
  Fragment,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "../../cn.js";
import { REPLAY_PRIVATE, ReplayWords } from "../../session-replay-marks.js";
import { CountFigure } from "../count-figure/count-figure.js";
import { OneLine } from "../one-line/one-line.js";
import { SPINNER_SIZE, SpinnerRing } from "../spinner/spinner.js";
import { SwitchMark } from "../switch/switch.js";
import { Tooltip } from "../tooltip/hint.js";
import {
  type FloatingEntry,
  groupKey,
  groupLines,
  heardOf,
  isPanel,
  MENU_DETAIL,
  MENU_HINT_SHOWN,
  MENU_ITEM_MARK,
  type MenuAction,
  type MenuEntry,
  type MenuPanel,
  type MenuSubmenu,
  secondLine,
} from "./menu-entry.js";
import { focusInto, inMenuTree, MENU_TREE_ATTRIBUTE, MenuPanelLayer } from "./menu-panel.js";
import {
  layerOf,
  MENU_ALIGN,
  MENU_INSET,
  MENU_MARGIN,
  MENU_START,
  type MenuAlign,
  type MenuLayer,
  type OpenMenu,
  SUBMENU_GAP,
  seenRect,
} from "./menu-place.js";
import { useSubmenuAim } from "./submenu-aim.js";

const SURFACE = "ui-menu z-menu data-[layer=dialog]:z-menu-over-dialog";

export interface DropdownMenuProps {
  readonly id: string;
  readonly label: string;
  readonly menu: OpenMenu;
  readonly groups: readonly (readonly FloatingEntry[])[];
  readonly heading?: ReactNode;
  readonly footer?: ReactNode;
  readonly openOnChecked: boolean;
  readonly openOn: string | undefined;
  readonly onClose: (focusBack: boolean) => void;
}

export function DropdownMenu({
  id,
  label,
  menu: { placement, opener, start },
  groups,
  heading,
  footer,
  openOnChecked,
  openOn,
  onClose,
}: DropdownMenuProps): React.JSX.Element {
  const panel = useRef<HTMLDivElement>(null);
  const layer = layerOf(opener);

  useLayoutEffect(() => {
    const el = panel.current;

    if (el === null) return undefined;
    const update = () => placeMenu(el, placement);
    update();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    ro?.observe(el);

    return () => ro?.disconnect();
  }, [placement]);

  useEffect(() => {
    const menu = document.getElementById(id);

    if (menu === null || inMenuTree(document.activeElement, id)) return;
    const rows = itemsOf(menu);

    const checked = openOnChecked
      ? rows.find((row) => row.getAttribute("aria-checked") === "true")
      : undefined;

    if (checked === undefined && start === MENU_START.MENU) menu.focus({ preventScroll: true });
    else focusRow(checked ?? rows[0] ?? menu);
  }, [id, start, openOnChecked]);

  useEffect(() => {
    const menu = document.getElementById(id);

    if (menu === null || !keysDropped(document.activeElement)) return;
    (itemsOf(menu)[0] ?? menu).focus({ preventScroll: true });
  });

  useEffect(() => {
    const pressed = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;

      if (inMenuTree(target, id)) return;

      if (opener.contains(target) && (togglesItself(opener) || secondaryPress(event))) return;

      if (!secondaryPress(event)) swallowNextClick();
      onClose(false);
    };

    const leave = () => onClose(false);

    const away = () => {
      if (document.querySelector(`.ui-menu-panel[${MENU_TREE_ATTRIBUTE}="${id}"]`) === null) {
        onClose(false);
      }
    };

    document.addEventListener("pointerdown", pressed, true);
    window.addEventListener("blur", away);
    window.addEventListener("resize", leave);

    return () => {
      document.removeEventListener("pointerdown", pressed, true);
      window.removeEventListener("blur", away);
      window.removeEventListener("resize", leave);
    };
  }, [id, opener, onClose]);

  return (
    <div ref={panel} className={SURFACE} data-layer={layer} {...{ [MENU_TREE_ATTRIBUTE]: id }}>
      {heading === undefined ? null : <div className="ui-menu-heading">{heading}</div>}
      <MenuLevel
        id={id}
        tree={id}
        groups={groups}
        label={label}
        layer={layer}
        opener={opener}
        openOn={openOn}
        onPick={(action) => {
          if (action.stays !== true) onClose(true);
          action.onSelect();
        }}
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

interface LevelProps {
  readonly id: string;
  readonly tree: string;
  readonly groups: readonly (readonly FloatingEntry[])[];
  readonly label: string;
  readonly layer: MenuLayer;
  readonly opener: HTMLElement;
  readonly openOn?: string | undefined;
  readonly onPick: (action: MenuAction) => void;
  readonly onClose: (focusBack: boolean) => void;
  readonly onBack?: () => void;
}

interface Glow {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly danger: boolean;
}

function MenuLevel({
  id,
  tree,
  groups,
  label,
  layer,
  opener,
  openOn,
  onPick,
  onClose,
  onBack,
}: LevelProps): React.JSX.Element {
  const uid = useId();
  const list = useRef<HTMLDivElement>(null);
  const beside = useRef<HTMLDivElement>(null);
  const [glow, setGlow] = useState<Glow | null>(null);

  const [sub, setSub] = useState<{ label: string; focus: boolean } | null>(
    openOn === undefined ? null : { label: openOn, focus: true },
  );

  const typed = useRef({ text: "", at: 0 });
  const items = groups.flat();
  const subIndex = items.findIndex((item) => !("onSelect" in item) && item.label === sub?.label);
  const subItem = items[subIndex];
  const aim = useSubmenuAim(beside, subItem !== undefined);

  const light = (row: HTMLElement | undefined) => {
    const next = row === undefined ? null : glowOf(row);
    setGlow((last) => (sameGlow(last, next) ? last : next));
  };

  useLayoutEffect(() => {
    if (list.current?.contains(document.activeElement))
      light(rowOf(list.current, document.activeElement));
  });

  const rowAt = (i: number) =>
    list.current?.querySelector<HTMLElement>(`[data-index="${i}"]`) ?? null;

  const openSub = (item: MenuSubmenu | MenuPanel, focus: boolean) => {
    const standing = beside.current;

    if (sub?.label !== item.label || standing === null) setSub({ label: item.label, focus });
    else if (isPanel(item)) focusInto(standing);
    else if (focus) focusRow(itemsOf(standing.querySelector('[role="menu"]'))[0]);
  };

  const back = () => {
    setSub(null);
    focusRow(rowAt(subIndex));
  };

  const activate = (item: FloatingEntry | undefined, keyboard: boolean) => {
    if (item === undefined) return;

    if ("onSelect" in item) {
      if (item.disabled !== true) onPick(item);
    } else openSub(item, keyboard || isPanel(item));
  };

  const typeahead = (key: string) => {
    const now = Date.now();
    typed.current.text = now - typed.current.at > 700 ? key : typed.current.text + key;
    typed.current.at = now;
    const q = typed.current.text.toLowerCase();
    const rows = itemsOf(list.current);
    const at = rows.findIndex((row) => row.matches(":focus"));
    const from = q.length === 1 ? at + 1 : Math.max(at, 0);

    for (let k = 0; k < rows.length; k += 1) {
      const row = rows[(from + k) % rows.length];

      if (items[indexOf(row)]?.label.toLowerCase().startsWith(q)) return focusRow(row);
    }
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const rows = itemsOf(list.current);
    const at = rows.findIndex((row) => row.matches(":focus"));
    const item = items[indexOf(rows[at])];

    const stop = () => {
      e.preventDefault();
      e.stopPropagation();
    };

    const go = (i: number) => {
      stop();

      if (sub !== null) setSub(null);
      focusRow(rows[(i + rows.length) % rows.length]);
    };

    const keyed = items.find(
      (each) => !("disabled" in each && each.disabled === true) && each.pressedBy?.(e) === true,
    );

    if (keyed !== undefined) {
      stop();

      return activate(keyed, true);
    }

    switch (e.key) {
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
        if (item !== undefined && !("onSelect" in item)) {
          stop();
          openSub(item, true);
        }

        return;
      case "ArrowLeft":
        if (onBack !== undefined) {
          stop();
          onBack();
        }

        return;
      case "Escape":
        stop();

        return onBack === undefined ? onClose(true) : onBack();
      case "Enter":
      case " ":
        stop();

        if (e.key === " " && Date.now() - typed.current.at < 700) return typeahead(" ");

        return activate(item, true);
      case "Tab":
        e.stopPropagation();

        return onClose(true);
      default:
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
          stop();
          typeahead(e.key);
        }
    }
  };

  const onPointerOver = (e: ReactPointerEvent<HTMLDivElement>) => {
    const row = rowOf(list.current, e.target);
    const item = items[indexOf(row)];

    if (row === undefined || item === undefined) return;
    const opens = "onSelect" in item ? undefined : item.label;

    if (opens !== undefined && e.pointerType === "touch") return;

    aim(
      () => {
        if (opens === undefined) setSub(null);
        else if (opens !== sub?.label) setSub({ label: opens, focus: false });
      },
      "items" in item ? row : undefined,
    );
  };

  const line = (item: FloatingEntry, inRow: boolean) => {
    const i = items.indexOf(item);
    const action: MenuAction = "onSelect" in item ? item : openerAction(item);
    const isOpen = i === subIndex;
    const choice = action.checked !== undefined && !inRow;

    const row = (
      <button
        type="button"
        className={cn("ui-menu-item", inRow && "ui-menu-row-item")}
        {...(choice
          ? { role: "menuitemcheckbox", "aria-checked": action.checked }
          : { role: "menuitem" })}
        tabIndex={-1}
        disabled={action.disabled}
        data-index={i}
        aria-label={heardOf(action) ?? (inRow ? action.label : undefined)}
        aria-disabled={action.disabled || undefined}
        aria-haspopup={"onSelect" in item ? undefined : isPanel(item) ? "dialog" : "menu"}
        aria-expanded={"onSelect" in item ? undefined : isOpen}
        aria-controls={isOpen ? `${uid}-sub` : undefined}
        aria-current={action.current ? "page" : undefined}
        data-current={action.current || undefined}
        data-danger={action.danger || undefined}
        data-rich={secondLine(action) || undefined}
        data-open={isOpen || undefined}
        onPointerDown={(e) => e.preventDefault()}
        onPointerEnter={action.onPoint}
        onPointerMove={(e) => {
          if (action.disabled) list.current?.focus({ preventScroll: true });
          else if (document.activeElement !== e.currentTarget)
            e.currentTarget.focus({ preventScroll: true });
        }}
        onClick={(e) => activate(item, e.detail === 0)}
      >
        {inRow ? <MenuRowFace action={action} /> : <MenuItemBody action={action} />}
      </button>
    );

    return (
      <Carded key={i} action={action}>
        {row}
      </Carded>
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
        onFocus={(e) => light(rowOf(list.current, e.target))}
        onBlur={(e: ReactFocusEvent<HTMLDivElement>) => light(rowOf(list.current, e.relatedTarget))}
        onPointerOver={onPointerOver}
        onPointerLeave={() => {
          if (rowOf(list.current, document.activeElement) !== undefined)
            list.current?.focus({ preventScroll: true });
        }}
      >
        {glow && (
          <span
            className="ui-menu-glow"
            aria-hidden="true"
            data-danger={glow.danger || undefined}
            style={{
              transform: `translate(${glow.left}px, ${glow.top}px)`,
              width: glow.width,
              height: glow.height,
            }}
          />
        )}
        {groups.map((group, index) => (
          <Fragment key={groupKey(group)}>
            {index > 0 && <hr className="ui-menu-rule" />}
            {groupLines(group).map((each) =>
              "row" in each ? (
                <MenuActionRow key={each.row} row={each.row}>
                  {each.actions.map((action) => line(action, true))}
                </MenuActionRow>
              ) : (
                line(each.entry, false)
              ),
            )}
          </Fragment>
        ))}
      </div>
      {subItem === undefined || "onSelect" in subItem ? null : isPanel(subItem) ? (
        <MenuPanelLayer
          key={subItem.label}
          entry={subItem}
          id={`${uid}-sub`}
          tree={tree}
          row={() => rowAt(subIndex)}
          opener={opener}
          layer={layer}
          surface={beside}
          entered={sub?.focus === true}
          onBack={back}
          onClose={onClose}
        />
      ) : (
        <SubMenu
          key={subItem.label}
          surface={beside}
          row={() => rowAt(subIndex)}
          focus={sub?.focus === true}
          level={{
            id: `${uid}-sub`,
            tree,
            groups: [subItem.items],
            label: subItem.label,
            layer,
            opener,
            onPick,
            onClose,
            onBack: back,
          }}
        />
      )}
    </>
  );
}

function SubMenu({
  surface,
  row,
  focus,
  level,
}: {
  surface: RefObject<HTMLDivElement | null>;
  row: () => HTMLElement | null;
  focus: boolean;
  level: LevelProps;
}): React.ReactPortal {
  const [from] = useState(() => row);

  useLayoutEffect(() => {
    const el = surface.current;
    const r = from()?.getBoundingClientRect();

    if (el === null || r === undefined) return;
    const inset = MENU_INSET;
    place(
      el,
      new DOMRect(r.left - inset, r.top - inset, r.width + 2 * inset, r.height + 2 * inset),
      "right",
      MENU_ALIGN.START,
      SUBMENU_GAP,
    );
  }, [surface, from]);

  useEffect(() => {
    if (focus) focusRow(itemsOf(surface.current?.querySelector('[role="menu"]') ?? null)[0]);
  }, [focus, surface]);

  return createPortal(
    <div
      ref={surface}
      className={SURFACE}
      data-layer={level.layer}
      {...{ [MENU_TREE_ATTRIBUTE]: level.tree }}
    >
      <MenuLevel {...level} />
    </div>,
    document.body,
  );
}

export function MenuItemBody({ action }: { action: MenuAction }): React.JSX.Element {
  const { detailPlace } = action;
  const wraps = detailPlace === MENU_DETAIL.WRAPPED || detailPlace === MENU_DETAIL.CLAMPED;

  const label = (
    <OneLine className="ui-menu-item-label" words={action.label}>
      <ReplayWords masked={action.replayMasked}>{action.label}</ReplayWords>
    </OneLine>
  );

  const detail = (
    <ReplayWords masked={action.replayMasked === true || action.detailMasked === true}>
      {action.detail}
    </ReplayWords>
  );

  return (
    <>
      {action.icon && (
        <span
          className={cn("ui-menu-item-icon", action.replayMasked && REPLAY_PRIVATE)}
          aria-hidden="true"
        >
          {action.icon}
        </span>
      )}
      <span className="ui-menu-item-copy" data-place={detailPlace}>
        {action.tag === undefined ? (
          label
        ) : (
          <span className="ui-menu-item-tagged">
            {label}
            {action.tag}
          </span>
        )}
        {action.detail === undefined ? null : wraps ? (
          <span className="ui-menu-item-detail">{detail}</span>
        ) : (
          <OneLine className="ui-menu-item-detail" words={action.detail}>
            {detail}
          </OneLine>
        )}
      </span>
      <ItemHint action={action} />
      <ItemEnd action={action} />
    </>
  );
}

function ItemHint({ action }: { action: MenuAction }): React.JSX.Element | null {
  const count =
    action.count === undefined || action.count <= 0 ? undefined : (
      <CountFigure value={action.count} />
    );

  if (action.hint !== undefined && action.hintShown === MENU_HINT_SHOWN.ON_HOVER) {
    return (
      <span className="ui-menu-item-hint" data-shown={MENU_HINT_SHOWN.ON_HOVER}>
        {count && <span className="ui-menu-item-hint-rest">{count}</span>}
        <span className="ui-menu-item-hint-hover">{action.hint}</span>
      </span>
    );
  }

  const shown = action.hint ?? count;

  return shown === undefined ? null : <span className="ui-menu-item-hint">{shown}</span>;
}

function ItemEnd({ action }: { action: MenuAction }): React.JSX.Element | null {
  if (action.busy !== undefined) {
    return (
      <span className="ui-menu-item-more">
        <SpinnerRing size={SPINNER_SIZE.SMALL} />
      </span>
    );
  }

  if (action.opens === true) {
    return (
      <span className="ui-menu-item-more" aria-hidden="true">
        <ChevronIcon />
      </span>
    );
  }

  if (action.checked === undefined) return null;

  if (action.mark === MENU_ITEM_MARK.SWITCH) return <SwitchMark checked={action.checked} />;

  return (
    <span className="ui-menu-item-check" aria-hidden="true">
      {action.checked && <CheckIcon />}
    </span>
  );
}

export function MenuRowFace({ action }: { action: MenuAction }): React.JSX.Element {
  if (action.icon !== undefined) return <span className="ui-menu-item-icon">{action.icon}</span>;

  return (
    <span className="tabular-nums">
      <ReplayWords masked={action.replayMasked}>{action.detail ?? action.label}</ReplayWords>
    </span>
  );
}

export function MenuActionRow({
  row,
  children,
}: {
  row: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of a menu's items is ARIA's group within its menu, not a form's fieldset.
    <div role="group" aria-label={row} className="ui-menu-row">
      <span className="ui-menu-item-copy" aria-hidden="true">
        <OneLine className="ui-menu-item-label" words={row}>
          {row}
        </OneLine>
      </span>
      {children}
    </div>
  );
}

export function Carded({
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

export function openerAction(item: Exclude<MenuEntry, MenuAction>): MenuAction {
  return { ...item, detailPlace: MENU_DETAIL.BESIDE, opens: true, onSelect: () => undefined };
}

const ANY_ROW = '[role^="menuitem"]';

function rowOf(menu: HTMLElement | null, target: EventTarget | null): HTMLElement | undefined {
  const row = target instanceof Element ? target.closest<HTMLElement>(ANY_ROW) : null;

  return row !== null && menu?.contains(row) ? row : undefined;
}

function indexOf(row: HTMLElement | undefined): number {
  return row === undefined ? -1 : Number(row.dataset.index);
}

export function itemsOf(menu: Element | null): HTMLElement[] {
  if (menu === null) return [];

  return [...menu.querySelectorAll<HTMLElement>(ANY_ROW)].filter(
    (row) => !row.matches(':disabled, [aria-disabled="true"]'),
  );
}

function focusRow(row: HTMLElement | null | undefined): void {
  row?.focus({ preventScroll: true });
  row?.scrollIntoView?.({ block: "nearest" });
}

export function keysDropped(now: Element | null): boolean {
  return now === null || now === document.body || !now.isConnected || now.matches(":disabled");
}

function glowOf(row: HTMLElement): Glow {
  return {
    left: row.offsetLeft,
    top: row.offsetTop,
    width: row.offsetWidth,
    height: row.offsetHeight,
    danger: row.hasAttribute("data-danger"),
  };
}

function sameGlow(one: Glow | null, other: Glow | null): boolean {
  if (one === null || other === null) return one === other;

  return (
    one.left === other.left &&
    one.top === other.top &&
    one.width === other.width &&
    one.height === other.height &&
    one.danger === other.danger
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

function placeMenu(el: HTMLElement, { x, y, align, grow, button }: OpenMenu["placement"]): void {
  if (button === undefined) {
    placeAtPoint(el, x, y, align);

    return;
  }

  const { left, top, right, bottom } = button;
  const box = new DOMRect(left, top, right - left, bottom - top);
  const gap = Math.abs(y - (grow === "up" ? top : bottom));
  const seen = seenRect();
  const room = seen.height - 2 * MENU_MARGIN;
  el.style.maxHeight = "";
  const h = el.offsetHeight;
  const below = seen.y + seen.height - bottom - gap - MENU_MARGIN;
  const above = top - seen.y - gap - MENU_MARGIN;
  const end = align === MENU_ALIGN.END;
  const across = end ? left - seen.x : seen.x + seen.width - right;

  if (h > below && h > above && h <= room && across >= el.offsetWidth + gap + MENU_MARGIN)
    place(el, box, end ? "left" : "right", MENU_ALIGN.START, gap);
  else place(el, box, grow === "up" ? "top" : "bottom", align, gap);
}

function placeAtPoint(el: HTMLElement, x: number, y: number, align: MenuAlign): void {
  const seen = seenRect();
  el.style.maxHeight = `${seen.height - 2 * MENU_MARGIN}px`;
  const w = el.offsetWidth;
  const right = seen.x + seen.width - MENU_MARGIN;
  const bottom = seen.y + seen.height - MENU_MARGIN;
  const left = align === MENU_ALIGN.END ? x - w : x;
  el.style.left = `${Math.round(Math.max(seen.x + MENU_MARGIN, Math.min(left, right - w)))}px`;
  el.style.top = `${Math.round(Math.max(seen.y + MENU_MARGIN, Math.min(y, bottom - el.offsetHeight)))}px`;
  el.dataset.side = "bottom";
  el.dataset.align = align;
}

function place(
  el: HTMLElement,
  r: DOMRect,
  side: "top" | "bottom" | "left" | "right",
  align: MenuAlign,
  gap: number,
): void {
  const pad = MENU_MARGIN;
  const seen = seenRect();
  const vw = seen.x + seen.width;
  const vh = seen.y + seen.height;
  el.style.maxHeight = "";
  const w = el.offsetWidth;
  const h = el.offsetHeight;

  const room = {
    bottom: vh - r.bottom - gap - pad,
    top: r.top - seen.y - gap - pad,
    right: vw - r.right - gap - pad,
    left: r.left - seen.x - gap - pad,
  };

  const flip = { top: "bottom", bottom: "top", left: "right", right: "left" } as const;
  let s: keyof typeof room = side;
  let a = align;
  let top: number;
  let left: number;
  const vertical = s === "top" || s === "bottom";

  if (room[s] < (vertical ? h : w) && room[flip[s]] > room[s]) s = flip[s];

  if (!vertical && room[s] < w) {
    s = "bottom";
    top = r.bottom - 2;
    left = Math.min(Math.max(seen.x + pad, r.left + 16), vw - pad - w);
    el.style.maxHeight = `${Math.max(120, vh - top - pad)}px`;
  } else if (s === "top" || s === "bottom") {
    const fit = Math.min(h, Math.max(120, room[s]));
    top = s === "bottom" ? r.bottom + gap : r.top - gap - fit;
    left = a === "start" ? r.left : r.right - w;

    if (a === "start" && left + w > vw - pad && r.right - w >= seen.x + pad) {
      a = "end";
      left = r.right - w;
    } else if (a === "end" && left < seen.x + pad && r.left + w <= vw - pad) {
      a = "start";
      left = r.left;
    }

    left = Math.min(Math.max(seen.x + pad, left), vw - pad - w);

    if (h > fit) el.style.maxHeight = `${fit}px`;
  } else {
    left = s === "right" ? r.right + gap : r.left - gap - w;
    top = a === "start" ? r.top : r.bottom - h;

    if (top + h > vh - pad) top = Math.max(seen.y + pad, vh - pad - h);

    if (top < seen.y + pad) top = seen.y + pad;

    if (h > seen.height - 2 * pad) el.style.maxHeight = `${seen.height - 2 * pad}px`;
  }

  el.style.top = `${Math.round(top)}px`;
  el.style.left = `${Math.round(left)}px`;
  el.dataset.side = s;
  el.dataset.align = a;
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
      <path className="ui-menu-tick" d="M5 14 8.5 17.5 19 6.5" pathLength={1} />
    </svg>
  );
}
