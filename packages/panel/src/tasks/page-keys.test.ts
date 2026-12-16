// @vitest-environment jsdom

import { PAGE_FIND_TYPE, withPageScripts } from "@repo/features/page-find";
import { PAGE_KEYS_TYPE, type PageKeyPress } from "@repo/features/page-keys";
import { type PageZoomTell, pageZoomTell } from "@repo/features/page-zoom";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Option, Schema } from "effect";
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { useAppCommand, useAppKeymap } from "../app-commands.js";
import { useWindowEscape } from "../window-escape.js";
import { useFrameKeys } from "./page-keys.js";

const typedMessageSchema = Schema.Struct({ type: Schema.String });

const readTypedMessage = Schema.decodeUnknownOption(typedMessageSchema);

type FrameWindow = Window & typeof globalThis;

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  vi.restoreAllMocks();
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
});

interface MountedFrame {
  readonly win: FrameWindow;
  readonly doc: Document;
  readonly postToFrame: (data: PageZoomTell) => void;
  readonly postFromFrame: (data: PageKeyPress) => void;
}

function mountScripts(
  frame: HTMLIFrameElement,
  bodyHtml = "<button id='btn'>Go</button>",
): MountedFrame {
  const html = withPageScripts(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const doc = frame.contentDocument;
  // SAFETY: jsdom iframe contentWindow exposes standard DOM constructors as globals.
  const win = frame.contentWindow as FrameWindow | null;

  if (doc === null || win === null) throw new Error("missing iframe document");
  doc.open();
  doc.write(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  doc.close();

  const postFromFrame = (data: PageKeyPress) => {
    window.dispatchEvent(new MessageEvent("message", { data, source: win }));
  };

  vi.spyOn(window, "postMessage").mockImplementation((data) => {
    window.dispatchEvent(new MessageEvent("message", { data, source: win }));
  });

  for (const script of parsed.querySelectorAll("script")) {
    const run = new Function(
      "window",
      "document",
      "parent",
      "addEventListener",
      "removeEventListener",
      "dispatchEvent",
      "Element",
      "HTMLElement",
      "Node",
      "Range",
      "Event",
      "getSelection",
      "getComputedStyle",
      "MutationObserver",
      "ResizeObserver",
      "CSS",
      "Highlight",
      "CSSStyleSheet",
      "innerWidth",
      "innerHeight",
      "scrollX",
      "scrollY",
      "scrollTo",
      script.textContent ?? "",
    );

    run(
      win,
      doc,
      window,
      win.addEventListener.bind(win),
      win.removeEventListener.bind(win),
      win.dispatchEvent.bind(win),
      win.Element,
      win.HTMLElement,
      win.Node,
      win.Range,
      win.Event,
      win.getSelection.bind(win),
      win.getComputedStyle.bind(win),
      win.MutationObserver,
      undefined,
      undefined,
      undefined,
      undefined,
      800,
      600,
      0,
      0,
      () => undefined,
    );
  }

  return {
    win,
    doc,
    postFromFrame,
    postToFrame: (data: PageZoomTell) => {
      win.dispatchEvent(new win.MessageEvent("message", { data, source: window }));
    },
  };
}

function pressIn(target: EventTarget, win: FrameWindow, init: KeyboardEventInit): KeyboardEvent {
  const event = new win.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);

  return event;
}

function Harness({
  onCommand,
  onFrame,
}: {
  onCommand: (command: string) => void;
  onFrame: (frame: HTMLIFrameElement | null) => void;
}): React.JSX.Element {
  const frame = useRef<HTMLIFrameElement>(null);
  useAppKeymap(true);
  useWindowEscape(undefined);
  useFrameKeys(frame);
  useAppCommand(APP_COMMAND.BACK, () => onCommand(APP_COMMAND.BACK));
  useAppCommand(APP_COMMAND.FORWARD, () => onCommand(APP_COMMAND.FORWARD));
  useAppCommand(APP_COMMAND.COMMAND_PALETTE, () => onCommand(APP_COMMAND.COMMAND_PALETTE));
  useAppCommand(APP_COMMAND.TOGGLE_SIDEBAR, () => onCommand(APP_COMMAND.TOGGLE_SIDEBAR));
  useAppCommand(APP_COMMAND.EXIT_FULL_SCREEN, () => onCommand(APP_COMMAND.EXIT_FULL_SCREEN));
  useAppCommand(APP_COMMAND.FIND, () => onCommand(APP_COMMAND.FIND));
  useAppCommand(APP_COMMAND.ZOOM_IN, () => onCommand(APP_COMMAND.ZOOM_IN));
  useAppCommand(APP_COMMAND.UNDO, () => onCommand(APP_COMMAND.UNDO));

  return createElement("iframe", {
    ref: (node: HTMLIFrameElement | null) => {
      frame.current = node;
      onFrame(node);
    },
    title: "Test page",
  });
}

function mountHarness(onCommand: (command: string) => void): HTMLIFrameElement {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  let iframe: HTMLIFrameElement | null = null;
  const client = new QueryClient();

  act(() => {
    root?.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(Harness, {
          onCommand,
          onFrame: (node) => {
            iframe = node;
          },
        }),
      ),
    );
  });

  if (iframe === null) throw new Error("iframe did not mount");

  return iframe;
}

test("forwards unhandled app-level chords and Escape from a focused Page iframe to the panel shortcut system", () => {
  const ran: string[] = [];
  const iframe = mountHarness((command) => ran.push(command));
  const { win, doc } = mountScripts(iframe);
  iframe.focus();

  const button = doc.getElementById("btn");

  if (button === null) throw new Error("missing button");

  pressIn(button, win, { key: "[", code: "BracketLeft", metaKey: true });
  pressIn(button, win, { key: "]", code: "BracketRight", metaKey: true });
  pressIn(button, win, { key: "k", code: "KeyK", metaKey: true });
  pressIn(button, win, { key: "b", code: "KeyB", metaKey: true });
  pressIn(button, win, { key: "Escape", code: "Escape" });

  expect(ran).toEqual([
    APP_COMMAND.BACK,
    APP_COMMAND.FORWARD,
    APP_COMMAND.COMMAND_PALETTE,
    APP_COMMAND.TOGGLE_SIDEBAR,
    APP_COMMAND.EXIT_FULL_SCREEN,
  ]);
});

test("does not forward keys when the Page calls event.preventDefault()", () => {
  const ran: string[] = [];
  const iframe = mountHarness((command) => ran.push(command));
  const { win, doc } = mountScripts(iframe);
  iframe.focus();

  const button = doc.getElementById("btn");

  if (button === null) throw new Error("missing button");

  button.addEventListener("keydown", (event) => {
    if (event.key === "Escape") event.preventDefault();
  });
  win.addEventListener("keydown", (event) => {
    if (event.metaKey && event.key === "k") event.preventDefault();
  });

  pressIn(button, win, { key: "Escape", code: "Escape" });
  pressIn(button, win, { key: "k", code: "KeyK", metaKey: true });
  pressIn(button, win, { key: "[", code: "BracketLeft", metaKey: true });

  expect(ran).toEqual([APP_COMMAND.BACK]);
});

test("keeps standard editing chords and plain, typing, and arrow keys inside the Page", () => {
  const ran: string[] = [];
  const iframe = mountHarness((command) => ran.push(command));

  const { win, doc } = mountScripts(
    iframe,
    "<input id='field' type='text' /><button id='btn'>Go</button>",
  );

  iframe.focus();

  const field = doc.getElementById("field");
  const button = doc.getElementById("btn");

  if (field === null || button === null) throw new Error("missing elements");

  const forwarded: string[] = [];

  const hear = (event: MessageEvent) => {
    if (event.source !== win) return;
    const message = readTypedMessage(event.data);

    if (Option.isSome(message) && message.value.type === PAGE_KEYS_TYPE) {
      forwarded.push(message.value.type);
    }
  };

  window.addEventListener("message", hear);

  try {
    pressIn(button, win, { key: "c", code: "KeyC", metaKey: true });
    pressIn(button, win, { key: "v", code: "KeyV", metaKey: true });
    pressIn(button, win, { key: "x", code: "KeyX", metaKey: true });
    pressIn(button, win, { key: "a", code: "KeyA", metaKey: true });
    pressIn(button, win, { key: "z", code: "KeyZ", metaKey: true });
    pressIn(button, win, { key: "z", code: "KeyZ", metaKey: true, shiftKey: true });
    pressIn(button, win, { key: "c", code: "KeyC", ctrlKey: true });
    pressIn(button, win, { key: "v", code: "KeyV", ctrlKey: true });
    pressIn(button, win, { key: "x", code: "KeyX", ctrlKey: true });
    pressIn(button, win, { key: "a", code: "KeyA", ctrlKey: true });
    pressIn(button, win, { key: "z", code: "KeyZ", ctrlKey: true });
    pressIn(button, win, { key: "z", code: "KeyZ", ctrlKey: true, shiftKey: true });
    pressIn(field, win, { key: "a", code: "KeyA" });
    pressIn(field, win, { key: "ArrowDown", code: "ArrowDown" });
    pressIn(field, win, { key: "ArrowLeft", code: "ArrowLeft", metaKey: true });
    pressIn(field, win, { key: "Backspace", code: "Backspace", metaKey: true });
    pressIn(button, win, { key: "Enter", code: "Enter" });

    expect(forwarded).toEqual([]);
    expect(ran).toEqual([]);
  } finally {
    window.removeEventListener("message", hear);
  }
});

test("does not double-fire chords already claimed by page-find or page-zoom", () => {
  const ran: string[] = [];
  const iframe = mountHarness((command) => ran.push(command));
  const { win, doc, postToFrame } = mountScripts(iframe);
  iframe.focus();

  const button = doc.getElementById("btn");

  if (button === null) throw new Error("missing button");

  postToFrame(pageZoomTell(1));

  const messages: string[] = [];

  const hear = (event: MessageEvent) => {
    if (event.source !== win) return;
    const message = readTypedMessage(event.data);

    if (Option.isSome(message)) messages.push(message.value.type);
  };

  window.addEventListener("message", hear);

  try {
    pressIn(button, win, { key: "f", code: "KeyF", metaKey: true });
    pressIn(button, win, { key: "g", code: "KeyG", metaKey: true });
    pressIn(button, win, { key: "g", code: "KeyG", metaKey: true, shiftKey: true });
    pressIn(button, win, { key: "+", code: "Equal", metaKey: true });
    pressIn(button, win, { key: "-", code: "Minus", metaKey: true });
    pressIn(button, win, { key: "0", code: "Digit0", metaKey: true });

    expect(messages).toEqual([
      PAGE_FIND_TYPE,
      PAGE_FIND_TYPE,
      PAGE_FIND_TYPE,
      "app-page-zoom",
      "app-page-zoom",
      "app-page-zoom",
    ]);
    expect(ran).toEqual([]);
  } finally {
    window.removeEventListener("message", hear);
  }
});

test("ignores forged key messages when unfocused or carrying non-forwardable keys", () => {
  const ran: string[] = [];
  const iframe = mountHarness((command) => ran.push(command));
  const { postFromFrame } = mountScripts(iframe);

  postFromFrame({
    type: PAGE_KEYS_TYPE,
    key: "k",
    code: "KeyK",
    altKey: false,
    ctrlKey: false,
    metaKey: true,
    shiftKey: false,
    repeat: false,
  });
  expect(ran).toEqual([]);

  iframe.focus();
  postFromFrame({
    type: PAGE_KEYS_TYPE,
    key: "z",
    code: "KeyZ",
    altKey: false,
    ctrlKey: false,
    metaKey: true,
    shiftKey: false,
    repeat: false,
  });
  expect(ran).toEqual([]);
});
