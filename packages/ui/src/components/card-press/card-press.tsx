import { SELECTION_WORDS } from "@repo/features/words";
import {
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useRef,
} from "react";
import { middleOpensTab } from "../../middle-press.js";
import { type ContextMenuProps, withContextMenu } from "../menu/context-menu.js";
import { rovingItem } from "../roving-keys/roving-keys.js";
import { holdRun, ListSelectionContext, selectableRow } from "../selection/list-selection.js";
import { SelectBox, type SelectBoxPlace } from "../selection/select-box.js";

export { SELECT_BOX_PLACE, type SelectBoxPlace } from "../selection/select-box.js";

const PRESS =
  "ui-card-press group/card-press peer/card-press flex min-w-0 flex-col items-stretch border-0 bg-transparent p-0 text-start text-inherit [font:inherit] disabled:cursor-default";

const REACH =
  "ui-card-press-reach absolute inset-0 rounded-control outline-offset-[calc(-1*var(--ui-focus-ring-width))] transition-[--ui-card-press-fill] duration-(--ui-duration-hover) ease-motion-exit group-data-[corner=menu]/card-press:rounded-menu group-data-[corner=tray]/card-press:rounded-card-tray group-data-[corner=within]/card-press:inset-ui-2 group-data-[corner=within]/card-press:rounded-control-compact group-data-[reach=card]/card-press:pointer-events-none group-[[data-selected=true]:not([data-corner=tray])]/card-press:bg-fill-selected group-[:active:not(:disabled)]/card-press:[--ui-card-press-fill:var(--ui-color-fill-pressed)]";

export const CARD_PRESS_REACH = {
  OVERLAY: "overlay",
  CARD: "card",
} as const;

export type CardPressReach = (typeof CARD_PRESS_REACH)[keyof typeof CARD_PRESS_REACH];

export const CARD_PRESS_CORNER = {
  CONTROL: "control",
  MENU: "menu",
  WITHIN: "within",
  TRAY: "tray",
} as const;

export type CardPressCorner = (typeof CARD_PRESS_CORNER)[keyof typeof CARD_PRESS_CORNER];

const CARD_PRESS_ATTRIBUTE = "data-card-press";

export const CARD_PRESS_SELECTOR = `[${CARD_PRESS_ATTRIBUTE}]`;

export const CARD_PRESS_REACH_ATTRIBUTE = "data-card-press-reach";

export const CARD_PRESS_CARD = {
  PARENT: "parent",
  MARKED: "marked",
} as const;

type CardPressCard = (typeof CARD_PRESS_CARD)[keyof typeof CARD_PRESS_CARD];

function cardOf(
  own: HTMLButtonElement | null,
  card: CardPressCard,
): HTMLElement | null | undefined {
  return card === CARD_PRESS_CARD.MARKED
    ? own?.closest<HTMLElement>(`[${CARD_PRESS_REACH_ATTRIBUTE}]`)
    : own?.parentElement;
}

export type CardPressEvent = Pick<
  MouseEvent,
  "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "button"
>;

type CardPressHintProps = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  | "onPointerEnter"
  | "onPointerLeave"
  | "onPointerDown"
  | "onTouchEnd"
  | "onClick"
  | "onFocus"
  | "onBlur"
  | "aria-describedby"
  | "aria-keyshortcuts"
  | "aria-pressed"
>;

const CONTROL =
  "a, button, input, select, textarea, summary, [role='button'], [role='menuitem'], [role='checkbox']";

export function CardPress({
  onPress,
  onOpenInTab,
  reach = CARD_PRESS_REACH.OVERLAY,
  reachCard = CARD_PRESS_CARD.PARENT,
  alsoPressedBy,
  corner = CARD_PRESS_CORNER.CONTROL,
  label,
  labelledBy,
  disabled = false,
  selectKey,
  selectBox,
  roving = false,
  ref,
  onKeyDown,
  contextMenu,
  onPointerDown,
  onTouchEnd,
  onClick,
  children,
  ...hint
}: CardPressHintProps & {
  onPress: (event: CardPressEvent) => void;
  onOpenInTab?: (() => void) | undefined;
  reach?: CardPressReach | undefined;
  reachCard?: CardPressCard | undefined;
  alsoPressedBy?: string | undefined;
  corner?: CardPressCorner | undefined;
  label?: string | undefined;
  labelledBy?: string | undefined;
  disabled?: boolean | undefined;
  selectKey?: string | undefined;
  selectBox?: SelectBoxPlace | undefined;
  roving?: boolean | undefined;
  ref?: RefObject<HTMLButtonElement | null> | undefined;
  onKeyDown?: ((event: KeyboardEvent<HTMLElement>) => void) | undefined;
  contextMenu?: ContextMenuProps | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const selecting = useContext(ListSelectionContext);
  const choosable = selecting !== undefined && selectKey !== undefined;
  const chosen = choosable && selecting.selected.has(selectKey);
  const own = useRef<HTMLButtonElement | null>(null);

  const held = useCallback(
    (element: HTMLButtonElement | null) => {
      own.current = element;

      if (ref !== undefined) ref.current = element;
    },
    [ref],
  );

  const latest = useRef({ onPress, alsoPressedBy, disabled });
  latest.current = { onPress, alsoPressedBy, disabled };
  useEffect(() => {
    const card = reach === CARD_PRESS_REACH.CARD ? cardOf(own.current, reachCard) : null;

    if (card === null || card === undefined) return undefined;

    const heard = (event: MouseEvent) => {
      const { onPress: press, alsoPressedBy: through, disabled: refused } = latest.current;
      const target = event.target instanceof Element ? event.target : null;

      if (refused || target === null || own.current?.contains(target)) return;
      const pressesCard = through !== undefined && target.closest(through) !== null;
      const control = target.closest(CONTROL);

      if (!pressesCard && control !== null && card.contains(control)) return;

      press(event);
    };

    card.addEventListener("click", heard, true);

    return () => card.removeEventListener("click", heard, true);
  }, [reach, reachCard]);

  return (
    <>
      <button
        ref={held}
        type="button"
        className={PRESS}
        data-reach={reach}
        data-corner={corner}
        {...{ [CARD_PRESS_ATTRIBUTE]: "" }}
        aria-label={label}
        aria-labelledby={labelledBy}
        aria-description={chosen ? SELECTION_WORDS.SELECTED : undefined}
        data-selected={chosen ? "true" : undefined}
        {...(choosable ? selectableRow(selectKey) : {})}
        {...(roving ? rovingItem() : {})}
        disabled={disabled}
        {...middleOpensTab(onOpenInTab, choosable ? holdRun : undefined)}
        onClick={(event: ReactMouseEvent<HTMLButtonElement>) => {
          if (!choosable) selecting?.passOver(event);

          if (!(choosable && selecting.press(selectKey, event))) onPress(event);
          onClick?.(event);
        }}
        onKeyDown={onKeyDown}
        {...hint}
        {...withContextMenu(contextMenu, { onPointerDown, onTouchEnd })}
      >
        {children}
        <span className={REACH} data-focus-ring="" aria-hidden="true" />
      </button>
      {choosable && !disabled && selectBox !== undefined ? (
        <SelectBox selectKey={selectKey} place={selectBox} />
      ) : null}
    </>
  );
}
