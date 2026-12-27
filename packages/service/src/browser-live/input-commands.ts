import {
  BROWSER_LIVE_CLIENT,
  BROWSER_LIVE_HISTORY,
  BROWSER_LIVE_KEY_ACTION,
  BROWSER_LIVE_MODIFIER,
  BROWSER_LIVE_MOUSE_ACTION,
  BROWSER_VIEWPORT_PRESET,
  BROWSER_VIEWPORT_PRESET_SIZE,
  type BrowserLiveClientMessage,
} from "@repo/features/browser-live-wire";
import type { CdpCommand } from "../agents/browser/browser-cdp.js";
import { CDP_METHOD } from "./cdp-messages.js";
import { onPage } from "./geometry.js";

export type QueuedInput =
  | { readonly command: CdpCommand; readonly move: boolean }
  | { readonly step: -1 | 1; readonly move: false }
  | { readonly activate: true; readonly move: false }
  | { readonly letGo: true; readonly move: false };

const MOUSE_EVENT = {
  [BROWSER_LIVE_MOUSE_ACTION.MOVE]: "mouseMoved",
  [BROWSER_LIVE_MOUSE_ACTION.DOWN]: "mousePressed",
  [BROWSER_LIVE_MOUSE_ACTION.UP]: "mouseReleased",
} as const;

export function foldMoves(batch: readonly QueuedInput[]): readonly QueuedInput[] {
  return batch.filter((input, at) => !(input.move && batch[at + 1]?.move === true));
}

function typedText(key: string, modifiers: number): string | undefined {
  if (key === "Enter") return "\r";

  if ((modifiers & (BROWSER_LIVE_MODIFIER.CONTROL | BROWSER_LIVE_MODIFIER.META)) !== 0)
    return undefined;

  return [...key].length === 1 ? key : undefined;
}

export type InputMessage = Exclude<
  BrowserLiveClientMessage,
  {
    readonly type:
      | typeof BROWSER_LIVE_CLIENT.TAKE_OVER
      | typeof BROWSER_LIVE_CLIENT.HAND_BACK
      | typeof BROWSER_LIVE_CLIENT.VIEWPORT
      | typeof BROWSER_LIVE_CLIENT.VIEWPORT_PRESET
      | typeof BROWSER_LIVE_CLIENT.NAVIGATE
      | typeof BROWSER_LIVE_CLIENT.HISTORY
      | typeof BROWSER_LIVE_CLIENT.WATCHING
      | typeof BROWSER_LIVE_CLIENT.INSPECT
      | typeof BROWSER_LIVE_CLIENT.PICK;
  }
>;

export type SteerMessage = Extract<
  BrowserLiveClientMessage,
  {
    readonly type:
      | typeof BROWSER_LIVE_CLIENT.NAVIGATE
      | typeof BROWSER_LIVE_CLIENT.HISTORY
      | typeof BROWSER_LIVE_CLIENT.VIEWPORT_PRESET;
  }
>;

export function steeringOf(message: SteerMessage): QueuedInput {
  if (message.type === BROWSER_LIVE_CLIENT.NAVIGATE) {
    return {
      command: { method: CDP_METHOD.NAVIGATE, params: { url: message.address } },
      move: false,
    };
  }

  if (message.type === BROWSER_LIVE_CLIENT.VIEWPORT_PRESET) {
    if (message.preset === BROWSER_VIEWPORT_PRESET.DESKTOP) {
      return { command: { method: CDP_METHOD.CLEAR_DEVICE_METRICS }, move: false };
    }

    const { width, height, mobile } = BROWSER_VIEWPORT_PRESET_SIZE[message.preset];

    return {
      command: {
        method: CDP_METHOD.SET_DEVICE_METRICS,
        params: { width, height, deviceScaleFactor: 1, mobile },
      },
      move: false,
    };
  }

  if (message.step === BROWSER_LIVE_HISTORY.RELOAD) {
    return { command: { method: CDP_METHOD.RELOAD }, move: false };
  }

  return { step: message.step === BROWSER_LIVE_HISTORY.BACK ? -1 : 1, move: false };
}

export function commandOf(
  message: InputMessage,
  viewport: { readonly width: number; readonly height: number } | undefined,
  page: { readonly width: number; readonly height: number } | undefined,
): QueuedInput | undefined {
  if (message.type === BROWSER_LIVE_CLIENT.TEXT) {
    return {
      command: { method: CDP_METHOD.INSERT_TEXT, params: { text: message.text } },
      move: false,
    };
  }

  if (message.type === BROWSER_LIVE_CLIENT.KEY) {
    const down = message.action === BROWSER_LIVE_KEY_ACTION.DOWN;
    const text = down ? typedText(message.key, message.modifiers) : undefined;
    const type = down ? (text === undefined ? "rawKeyDown" : "keyDown") : "keyUp";

    const params = {
      type,
      key: message.key,
      code: message.code,
      modifiers: message.modifiers,
      windowsVirtualKeyCode: message.keyCode,
      nativeVirtualKeyCode: message.keyCode,
      ...(text !== undefined && { text, unmodifiedText: text }),
    };

    return { command: { method: CDP_METHOD.KEY, params }, move: false };
  }

  if (viewport === undefined || page === undefined) return undefined;
  const { x, y } = onPage(message, viewport, page);

  if (message.type === BROWSER_LIVE_CLIENT.WHEEL) {
    const params = {
      type: "mouseWheel",
      x,
      y,
      deltaX: message.deltaX,
      deltaY: message.deltaY,
      modifiers: message.modifiers,
    };

    return { command: { method: CDP_METHOD.MOUSE, params }, move: false };
  }

  const params = {
    type: MOUSE_EVENT[message.action],
    x,
    y,
    button: message.button,
    buttons: message.buttons,
    clickCount: message.clickCount,
    modifiers: message.modifiers,
  };

  const move = message.action === BROWSER_LIVE_MOUSE_ACTION.MOVE && message.buttons === 0;

  return { command: { method: CDP_METHOD.MOUSE, params }, move };
}
