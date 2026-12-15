import { LAYOUT_SIZE, READING_WIDTH, SPACE } from "./tokens/space.js";

const PANE_KEPT_SHARE = 0.25;

const TRAY_SHARE = 0.55;

const KEYBOARD_ROOM_SHARE = 0.65;

const TOP_CHROME_RESERVE = 104;

export function trayBodyMaxHeight({
  windowHeight,
  keyboardOverlap,
  safeTop,
  safeBottom,
  headHeight,
}: {
  readonly windowHeight: number;
  readonly keyboardOverlap: number;
  readonly safeTop: number;
  readonly safeBottom: number;
  readonly headHeight: number;
}): number {
  const { BODY_MIN, BODY_MAX } = LAYOUT_SIZE.DOCKED_TRAY;

  if (keyboardOverlap > 0) {
    const clearSpace = Math.max(0, windowHeight - keyboardOverlap - safeTop - headHeight);
    const aboveKeyboard = Math.max(0, clearSpace - TOP_CHROME_RESERVE);
    const preferred = Math.round(aboveKeyboard * KEYBOARD_ROOM_SHARE);
    const floor = Math.min(BODY_MIN, clearSpace);

    return Math.min(BODY_MAX, Math.max(floor, preferred));
  }

  const usable = Math.max(0, windowHeight - safeTop - safeBottom - headHeight);
  const maxByPane = Math.round(usable * (1 - PANE_KEPT_SHARE));
  const preferred = Math.min(BODY_MAX, Math.round(usable * TRAY_SHARE));

  return Math.max(Math.min(BODY_MIN, maxByPane), Math.min(preferred, maxByPane));
}

export function trayColumnWidth({
  windowWidth,
  safeLeft,
  safeRight,
}: {
  readonly windowWidth: number;
  readonly safeLeft: number;
  readonly safeRight: number;
}): number {
  const available = Math.max(0, windowWidth - safeLeft - safeRight);

  return Math.min(available, READING_WIDTH + SPACE.S4 + SPACE.S4);
}

export function trayBodyContentWidth(columnWidth: number): number {
  return Math.max(0, columnWidth - SPACE.S4 - SPACE.S4);
}
