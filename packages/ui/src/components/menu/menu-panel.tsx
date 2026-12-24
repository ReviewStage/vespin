import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isComposingKey } from "../../composing-key.js";
import { cssCustomProperties } from "../../css.js";
import { askedStyleWidth, POPOVER_WIDTH } from "../anchored-popover/anchored-popover.js";
import { iconPickerChoiceOf } from "../icon-picker/icon-picker.js";
import { hintedControlOf } from "../tooltip/hint.js";
import type { MenuPanel } from "./menu-entry.js";
import {
  MENU_INSET,
  MENU_MARGIN,
  type MenuLayer,
  type SeenRect,
  SUBMENU_GAP,
  seenRect,
} from "./menu-place.js";

export const MENU_TREE_ATTRIBUTE = "data-menu-tree";

export function inMenuTree(target: Node | null, tree: string): boolean {
  const seen = new Set<Node>();
  let on = target;

  while (on !== null && !seen.has(on)) {
    seen.add(on);
    const element = on instanceof Element ? on : on.parentElement;
    const surface = element?.closest(`[${MENU_TREE_ATTRIBUTE}]`);

    if (surface?.getAttribute(MENU_TREE_ATTRIBUTE) === tree) return true;
    on = hintedControlOf(on) ?? iconPickerChoiceOf(on) ?? null;
  }

  return false;
}

const PANEL_CONTROL = 'button, [href], [tabindex]:not([tabindex="-1"])';

function focusIn(panel: HTMLElement): boolean {
  const focused = document.activeElement;

  if (focused === null) return false;

  return panel.contains(focused) || panel.contains(iconPickerChoiceOf(focused) ?? null);
}

export function focusInto(panel: HTMLElement): void {
  if (focusIn(panel)) return;

  const start =
    panel.querySelector<HTMLElement>('input:not([type="hidden"]), textarea') ??
    panel.querySelector<HTMLElement>(PANEL_CONTROL) ??
    panel;

  start.focus({ preventScroll: true });
}

export function leftLeaves(target: EventTarget): boolean {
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
  const after = menu.right + SUBMENU_GAP;
  const before = menu.left - SUBMENU_GAP - size.width;
  const x = after + size.width <= right || before < seen.x + MENU_MARGIN ? after : before;
  const down = item.top - MENU_INSET;
  const y = down + size.height <= bottom ? down : item.bottom + MENU_INSET - size.height;

  return {
    left: Math.max(seen.x + MENU_MARGIN, Math.min(x, right - size.width)),
    top: Math.max(seen.y + MENU_MARGIN, Math.min(y, bottom - size.height)),
  };
}

function windowChord(event: React.KeyboardEvent): boolean {
  return (event.metaKey || event.ctrlKey) && !event.defaultPrevented;
}

export function MenuPanelLayer({
  entry,
  id,
  tree,
  row,
  opener,
  layer,
  surface,
  entered,
  onBack,
  onClose,
}: {
  entry: MenuPanel;
  id: string;
  tree: string;
  row: () => HTMLElement | null;
  opener: HTMLElement;
  layer: MenuLayer;
  surface: React.RefObject<HTMLDivElement | null>;
  entered: boolean;
  onBack: () => void;
  onClose: (returnFocus: boolean) => void;
}): React.ReactPortal {
  const [place, setPlace] = useState<PanelPlace | undefined>(undefined);
  const [seen] = useState(seenRect);
  const rowNow = useRef(row);
  rowNow.current = row;

  useLayoutEffect(() => {
    const panel = surface.current;
    const menu = document.getElementById(tree)?.parentElement ?? null;

    if (panel === null || menu === null) return undefined;

    const measure = () => {
      const item = rowNow.current();

      if (item === null) return;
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
  }, [surface, tree, seen]);

  const [enteredFirst] = useState(entered);
  useEffect(() => {
    if (enteredFirst && surface.current !== null) focusInto(surface.current);
  }, [enteredFirst, surface]);

  const backNow = useRef(onBack);
  backNow.current = onBack;
  const back = useCallback(() => backNow.current(), []);

  const doors = useMemo(
    () => ({ back, close: () => onClose(true), entered: enteredFirst }),
    [back, onClose, enteredFirst],
  );

  return createPortal(
    // biome-ignore lint/a11y/useSemanticElements: a panel beside its menu holds a list and its search, not a form's fields, so it is no `<fieldset>`.
    <div
      ref={surface}
      id={id}
      role="group"
      aria-label={entry.label}
      className="ui-menu-panel fixed isolate z-menu data-[layer=dialog]:z-menu-over-dialog"
      data-layer={layer}
      {...{ [MENU_TREE_ATTRIBUTE]: tree }}
      style={{
        left: place?.left ?? 0,
        top: place?.top ?? 0,
        width: askedStyleWidth(entry.width ?? POPOVER_WIDTH.REGULAR),
        ...cssCustomProperties({ "--ui-popover-room": `${seen.height - 2 * MENU_MARGIN}px` }),
      }}
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") focusInto(event.currentTarget);
      }}
      onKeyDown={(event) => {
        if (!windowChord(event)) event.stopPropagation();

        if (event.defaultPrevented || isComposingKey(event)) return;

        if (event.key !== "Escape" && !(event.key === "ArrowLeft" && leftLeaves(event.target))) {
          return;
        }

        event.preventDefault();
        back();
      }}
      onBlur={(event) => {
        const left = event.relatedTarget;

        if (!(left instanceof Node) || opener.contains(left) || inMenuTree(left, tree)) return;
        onClose(false);
      }}
    >
      {entry.panel(doors)}
    </div>,
    document.body,
  );
}
