import { MOVE_WORDS } from "@repo/features/words";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAppCommand } from "../app-commands.js";
import type { MenuAction, MenuEntry } from "./action-menu.js";

export interface RowPlace {
  readonly at: number;
  readonly count: number;
  readonly onMove: (from: number, to: number) => void;
}

export const ROW_RUN = {
  DOWN: "down",
  ALONG: "along",
} as const;

export type RowRun = (typeof ROW_RUN)[keyof typeof ROW_RUN];

const RowPlaceContext = createContext<RowPlace | undefined>(undefined);

export function RowPlaced({
  place,
  children,
}: {
  place: RowPlace | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return <RowPlaceContext value={place}>{children}</RowPlaceContext>;
}

interface KeptRowPlace {
  readonly place: RowPlace;
  move: RowPlace["onMove"];
}

export function useRowPlaces(): (key: string, place: RowPlace | undefined) => RowPlace | undefined {
  const kept = useRef(new Map<string, KeptRowPlace>()).current;

  return (key, place) => {
    if (place === undefined) {
      kept.delete(key);

      return undefined;
    }

    const was = kept.get(key);

    if (was !== undefined && was.place.at === place.at && was.place.count === place.count) {
      was.move = place.onMove;

      return was.place;
    }

    const entry: KeptRowPlace = {
      place: { at: place.at, count: place.count, onMove: (from, to) => entry.move(from, to) },
      move: place.onMove,
    };

    kept.set(key, entry);

    return entry.place;
  };
}

export function useRowPlace(): RowPlace | undefined {
  return useContext(RowPlaceContext);
}

function rowMoveActions(place: RowPlace | undefined, run: RowRun = ROW_RUN.DOWN): MenuAction[] {
  if (place === undefined) return [];
  const { at, count, onMove } = place;
  const along = run === ROW_RUN.ALONG;

  const back: MenuAction = {
    label: along ? "Move left" : MOVE_WORDS.UP,
    icon: along ? <ArrowLeftIcon /> : <ArrowUpIcon />,
    command: along ? APP_COMMAND.MOVE_TAB_LEFT : APP_COMMAND.MOVE_ROW_UP,
    onSelect: () => onMove(at, at - 1),
  };

  const on: MenuAction = {
    label: along ? "Move right" : MOVE_WORDS.DOWN,
    icon: along ? <ArrowRightIcon /> : <ArrowDownIcon />,
    command: along ? APP_COMMAND.MOVE_TAB_RIGHT : APP_COMMAND.MOVE_ROW_DOWN,
    onSelect: () => onMove(at, at + 1),
  };

  return [...(at > 0 ? [back] : []), ...(at < count - 1 ? [on] : [])];
}

function takesAway(entry: MenuEntry): boolean {
  return (
    ("danger" in entry && entry.danger === true) ||
    ("icon" in entry && entry.icon?.type === GLYPH.DELETE)
  );
}

function destroys(group: readonly MenuEntry[] | undefined): boolean {
  return group !== undefined && group.length > 0 && group.every(takesAway);
}

export function withRowMoves(
  groups: readonly (readonly MenuEntry[])[],
  place: RowPlace | undefined,
  run: RowRun = ROW_RUN.DOWN,
): readonly (readonly MenuEntry[])[] {
  const moves = rowMoveActions(place, run);

  if (moves.length === 0) return groups;

  if (run === ROW_RUN.ALONG) return [moves, ...groups];
  const last = groups.at(-1);

  return destroys(last) && last !== undefined
    ? [...groups.slice(0, -1), moves, last]
    : [...groups, moves];
}

const MOVE_LIST = "data-row-moves";

const MOVING_ROW = ":scope > li";

const ROW_INDEX = "data-index";

const TYPING = "input, textarea, select, [contenteditable]";

type UseRowMoveKeysResult = {
  ref: (list: HTMLElement | null) => void;
  [MOVE_LIST]: "";
};

export function useRowMoveKeys(
  move: ((from: number, to: number) => void) | undefined,
): UseRowMoveKeysResult {
  const [list, setList] = useState<HTMLElement | null>(null);
  const [held, setHeld] = useState(false);
  const movable = move !== undefined;
  useEffect(() => {
    if (list === null || !movable) return undefined;

    const ownTarget = (target: EventTarget | null) =>
      target instanceof Element && target.closest(`[${MOVE_LIST}]`) === list;

    const holds = (target: EventTarget | null) =>
      ownTarget(target) && !(target instanceof Element && target.matches(TYPING));

    const focusIn = (event: FocusEvent) => {
      if (ownTarget(event.target)) setHeld(holds(event.target));
    };

    const focusOut = (event: FocusEvent) => {
      if (ownTarget(event.target)) setHeld(false);
    };

    list.addEventListener("focusin", focusIn);
    list.addEventListener("focusout", focusOut);
    setHeld(holds(document.activeElement));

    return () => {
      list.removeEventListener("focusin", focusIn);
      list.removeEventListener("focusout", focusOut);
      setHeld(false);
    };
  }, [list, movable]);

  const step = (by: -1 | 1) => {
    const control = document.activeElement;

    if (list === null || move === undefined || !(control instanceof HTMLElement)) return;
    const rows = [...list.querySelectorAll<HTMLElement>(MOVING_ROW)];
    const drawnAt = rows.findIndex((row) => row.contains(control));
    const row = rows[drawnAt];

    if (row === undefined) return;
    const placed = row.getAttribute(ROW_INDEX);
    const at = placed === null ? drawnAt : Number(placed);

    if (at + by < 0 || (placed === null && at + by >= rows.length)) return;
    flushSync(() => move(at, at + by));

    if (control.isConnected && document.activeElement !== control) control.focus();
  };

  const offered = held && move !== undefined;
  useAppCommand(APP_COMMAND.MOVE_ROW_UP, offered ? () => step(-1) : undefined);
  useAppCommand(APP_COMMAND.MOVE_ROW_DOWN, offered ? () => step(1) : undefined);

  return { ref: setList, [MOVE_LIST]: "" };
}
