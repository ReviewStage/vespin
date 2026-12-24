import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDisclosure } from "../../use-disclosure.js";
import { ROVING_STOP, rovingItem, useRovingKeys } from "../roving-keys/roving-keys.js";
import { SCROLL_SIZE, ScrollArea } from "../scroll-area/scroll-area.js";
import type { ContextMenuProps } from "./context-menu.js";
import {
  Carded,
  DropdownMenu,
  itemsOf,
  keysDropped,
  MenuActionRow,
  MenuItemBody,
  MenuRowFace,
  openerAction,
} from "./dropdown-menu.js";
import {
  entryKey,
  groupKey,
  groupLines,
  heardOf,
  inlinePages,
  isPage,
  isPanel,
  type MenuAction,
  type MenuEntry,
  type MenuPage,
  type MenuPanel,
  type MenuSubmenu,
  secondLine,
} from "./menu-entry.js";
import { focusInto, leftLeaves } from "./menu-panel.js";
import {
  atPointer,
  dropBelow,
  dropBelowStart,
  MENU_ALIGN,
  MENU_START,
  type MenuPlacement,
  type OpenMenu,
} from "./menu-place.js";
import { inNarrowRoom, MenuSheetFrame } from "./menu-sheet.js";
import { useTouchHold } from "./touch-hold.js";

export {
  MENU_DETAIL,
  MENU_HINT_SHOWN,
  MENU_ITEM_MARK,
  type MenuAction,
  type MenuDetailPlace,
  type MenuEntry,
  type MenuHintShown,
  type MenuItemMark,
  type MenuKeyMatch,
  type MenuPage,
  type MenuPanel,
  type MenuPanelDoors,
  type MenuSubmenu,
} from "./menu-entry.js";

export {
  atPointer,
  dropBelow,
  dropBelowStart,
  MENU_ALIGN,
  MENU_DROP,
  MENU_KEEPS_CLEAR,
  type MenuPlacement,
  type OpenMenu,
  riseAbove,
  riseAboveEnd,
} from "./menu-place.js";

export interface SteeredMenuItem {
  id: string;
  highlighted: boolean;
  onHover: () => void;
  expanded?: boolean | undefined;
}

export interface MenuSubject {
  readonly mark?: React.ReactNode;
  readonly name: string;
  readonly detail?: string | undefined;
}

export interface DrawnMenu extends OpenMenu {
  id: string;
  leaving: boolean;
  ref: (element: HTMLElement | null) => void;
}

export function opensMenu(event: React.KeyboardEvent): boolean {
  return event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");
}

function startOn(event: React.MouseEvent): OpenMenu["start"] {
  const pointed = event.detail > 0 || event.clientX !== 0 || event.clientY !== 0;

  return pointed ? MENU_START.MENU : MENU_START.FIRST;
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

  const show = useCallback(
    (
      placement: MenuPlacement,
      element: HTMLElement,
      start: OpenMenu["start"] = MENU_START.FIRST,
    ) => {
      opener.current = element;
      setMenu({ placement, opener: element, start });
      setStanding(true);
    },
    [],
  );

  const drawn: DrawnMenu | undefined =
    mounted && menu !== undefined ? { ...menu, id, leaving, ref } : undefined;

  const trigger = (place: (button: HTMLElement) => MenuPlacement = dropBelow) => ({
    "aria-haspopup": "menu" as const,
    "aria-expanded": standing,
    "aria-controls": standing && drawn !== undefined ? id : undefined,
    onClick: (event: React.MouseEvent<HTMLElement>) => {
      if (standing) close(true);
      else show(place(event.currentTarget), event.currentTarget, startOn(event));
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
      show(atPointer(event, place), opener?.current ?? event.currentTarget, startOn(event));
    },
    onPointerDown: (event) => {
      const element = event.currentTarget;
      hold.start(event, ({ x, y }) =>
        show({ x, y, align: MENU_ALIGN.START }, opener?.current ?? element, MENU_START.MENU),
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

export function MenuItem({
  action,
  steered,
  onChoose,
}: {
  action: MenuAction;
  steered: SteeredMenuItem;
  onChoose: () => void;
}): React.JSX.Element {
  const heard = heardOf(action);
  const body = <MenuItemBody action={action} />;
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
    "data-danger": action.danger ? "true" : undefined,
    "data-rich": secondLine(action) ? "true" : undefined,
    "data-current": action.current === true ? "true" : undefined,
    "aria-current": action.current === true ? ("page" as const) : undefined,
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
    "data-danger": action.danger ? "true" : undefined,
    "data-rich": secondLine(action) ? "true" : undefined,
    "data-current": action.current === true ? "true" : undefined,
    "aria-current": action.current === true ? ("page" as const) : undefined,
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
      <button
        {...shared}
        role="menuitem"
        aria-label={heard ?? action.label}
        className={"ui-menu-item ui-menu-row-item"}
      >
        <MenuRowFace action={action} />
      </button>
    );
  }

  const body = <MenuItemBody action={{ ...action, hint: undefined }} />;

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
                <MenuActionRow key={line.row} row={line.row}>
                  {line.actions.map((action) => (
                    <SheetItem
                      key={entryKey(action)}
                      action={action}
                      inRow
                      onChoose={() => onChoose(action)}
                    />
                  ))}
                </MenuActionRow>
              );
            }

            const { entry } = line;

            return !("onSelect" in entry) ? (
              <SheetItem
                key={entry.label}
                action={openerAction(entry)}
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
    (itemsOf(list)[0] ?? list.closest<HTMLElement>(".ui-dialog"))?.focus({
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
                {heading === undefined ? null : <div className="ui-menu-heading">{heading}</div>}
                <SheetRows groups={groups} onChoose={choose} onOpen={open} />
                {footer === undefined ? null : <div className="ui-menu-footer">{footer}</div>}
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

export function Menu(props: MenuProps): React.ReactPortal | null {
  const { menu, groups, openOnChecked = false, openOn } = props;
  const { placement } = menu;
  const sheet = useMemo(() => inNarrowRoom(), [placement]);

  if (!sheet && menu.leaving) return null;

  return createPortal(
    sheet ? (
      <MenuSheet {...props} />
    ) : (
      <DropdownMenu
        id={menu.id}
        label={props.label}
        menu={menu}
        groups={inlinePages(groups)}
        heading={props.heading}
        footer={props.footer}
        openOnChecked={openOnChecked}
        openOn={openOn}
        onClose={props.onClose}
      />
    ),
    document.body,
  );
}
