// @vitest-environment jsdom

import { APP_COMMAND, type AppCommand } from "@repo/settings/shortcuts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { useAppCommand, useAppKeymap, useMenuCommands } from "../app-commands.js";
import { fakeAppPlatform } from "../testing/app-platform.js";
import { type FocusSteps, useFocusSteps } from "./inbox-focus-steps.js";

let root: Root | undefined;
let host: HTMLDivElement | undefined;

type HeardCommand = (command: AppCommand) => void;

interface HeardCommands {
  readonly menu: HeardCommand[];
  readonly swipe: HeardCommand[];
}

const heard: HeardCommands = { menu: [], swipe: [] };

let platformInstalled: (() => void) | undefined;

afterEach(() => {
  platformInstalled?.();
  platformInstalled = undefined;
  heard.menu.length = 0;
  heard.swipe.length = 0;
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
});

const STEPPED = {
  BACK: "focus-back",
  FORWARD: "focus-forward",
  WINDOW_BACK: "window-back",
  WINDOW_FORWARD: "window-forward",
} as const;

type Stepped = (typeof STEPPED)[keyof typeof STEPPED];

function Focus({ steps }: { steps: FocusSteps }): React.JSX.Element {
  const frame = useRef<HTMLDivElement | null>(null);
  const holds = () => frame.current?.contains(document.activeElement) === true;
  useFocusSteps(steps, holds);

  return createElement("div", { ref: frame }, createElement("textarea", { "aria-label": "Reply" }));
}

function Window({
  steps,
  onStep,
}: {
  steps: FocusSteps;
  onStep: (stepped: Stepped) => void;
}): React.JSX.Element {
  useAppKeymap(true);
  useMenuCommands(true);
  useAppCommand(APP_COMMAND.BACK, () => onStep(STEPPED.WINDOW_BACK));
  useAppCommand(APP_COMMAND.FORWARD, () => onStep(STEPPED.WINDOW_FORWARD));

  return createElement(Focus, { steps });
}

function mounted(has: { back: boolean; forward: boolean }): readonly Stepped[] {
  const ran: Stepped[] = [];
  platformInstalled = fakeAppPlatform({
    onMenuCommand: (listener) => {
      heard.menu.push(listener);

      return () => undefined;
    },
    onSwipeCommand: (listener) => {
      heard.swipe.push(listener);

      return () => undefined;
    },
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  const steps: FocusSteps = {
    back: has.back ? () => ran.push(STEPPED.BACK) : undefined,
    forward: has.forward ? () => ran.push(STEPPED.FORWARD) : undefined,
  };

  act(() => {
    root?.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(Window, { steps, onStep: (stepped) => ran.push(stepped) }),
      ),
    );
  });

  const reply = host.querySelector("textarea");

  if (reply === null) throw new Error("the reply box did not mount");
  reply.focus();

  return ran;
}

function press(init: KeyboardEventInit): void {
  const target = document.activeElement ?? document.body;

  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
    );
  });
}

const BACK_KEY = { key: "[", code: "BracketLeft", metaKey: true } as const;
const FORWARD_KEY = { key: "]", code: "BracketRight", metaKey: true } as const;

test("⌘[ and ⌘] step through Focus cards while typing in the card's reply box", () => {
  const ran = mounted({ back: true, forward: true });

  press(BACK_KEY);
  press(FORWARD_KEY);
  press({ key: "k", code: "KeyK" });
  press({ key: "j", code: "KeyJ" });

  expect(ran).toEqual([STEPPED.BACK, STEPPED.FORWARD]);
});

test("⌘[ and ⌘] fall through to window history with no Focus card to step to", () => {
  const ran = mounted({ back: false, forward: false });

  press(BACK_KEY);
  press(FORWARD_KEY);

  expect(ran).toEqual([STEPPED.WINDOW_BACK, STEPPED.WINDOW_FORWARD]);
});

test("⌘[ goes to window history while the focus is outside the Focus cards", () => {
  const ran = mounted({ back: true, forward: true });
  const outside = document.createElement("button");
  document.body.append(outside);
  outside.focus();

  press(BACK_KEY);
  outside.remove();

  expect(ran).toEqual([STEPPED.WINDOW_BACK]);
});

function deliver(listeners: readonly HeardCommand[], command: AppCommand): void {
  act(() => {
    for (const listener of listeners) listener(command);
  });
}

test("a trackpad swipe never steps Focus cards, while the menu's Back and Forward still do", () => {
  const ran = mounted({ back: true, forward: true });

  deliver(heard.swipe, APP_COMMAND.BACK);
  deliver(heard.swipe, APP_COMMAND.FORWARD);
  deliver(heard.menu, APP_COMMAND.BACK);
  deliver(heard.menu, APP_COMMAND.FORWARD);

  expect(ran).toEqual([STEPPED.BACK, STEPPED.FORWARD]);
});

test("a trackpad swipe stays on the first Focus card rather than leaving it for window history", () => {
  const ran = mounted({ back: false, forward: true });

  deliver(heard.swipe, APP_COMMAND.BACK);
  deliver(heard.menu, APP_COMMAND.BACK);

  expect(ran).toEqual([STEPPED.WINDOW_BACK]);
});

test("a trackpad swipe still goes back through window history away from the Focus cards", () => {
  const ran = mounted({ back: true, forward: true });
  const outside = document.createElement("button");
  document.body.append(outside);
  outside.focus();

  deliver(heard.swipe, APP_COMMAND.BACK);
  outside.remove();

  expect(ran).toEqual([STEPPED.WINDOW_BACK]);
});
