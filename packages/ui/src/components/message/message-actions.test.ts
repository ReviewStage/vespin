// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Announcer } from "../announcer/announcer.js";
import { CopyMessageButton, MessageActionButton, MessageActions } from "./message-actions.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;

let host: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const SAID = { COPIED: "Copied", FAILED: "Could not copy" } as const;

function drawCopy(copy: (text: string) => Promise<void>): HTMLButtonElement | null {
  act(() =>
    root.render(
      createElement(
        "div",
        null,
        createElement(
          MessageActions,
          null,
          createElement(CopyMessageButton, { text: "Ship it", copy }),
        ),
        createElement(Announcer),
      ),
    ),
  );

  return host.querySelector<HTMLButtonElement>('button[aria-label="Copy message"]');
}

test.each([
  ["lands", SAID.COPIED, () => Promise.resolve()],
  ["is refused", SAID.FAILED, () => Promise.reject(new Error("refused"))],
])("a copy that %s says %s beside the button, then stops", async (_, said, write) => {
  const copy = vi.fn(write);
  const button = drawCopy(copy);
  await act(async () => button?.click());

  expect(copy).toHaveBeenCalledExactlyOnceWith("Ship it");
  expect(
    host.querySelector(said === SAID.COPIED ? "[role=status]" : "[role=alert]")?.textContent,
  ).toBe(said);
  expect(document.querySelector("[role=tooltip]")?.textContent).toBe(said);
  act(() => vi.advanceTimersByTime(3000));

  expect(document.querySelector("[role=tooltip]")).toBeNull();
});

test("a disabled action keeps its place in the tab order, says why, and takes no press", () => {
  const onClick = vi.fn();
  act(() =>
    root.render(
      createElement(MessageActionButton, {
        label: "Fork",
        tip: "Fork: Ada's Mac is offline",
        disabled: true,
        onClick,
        children: null,
      }),
    ),
  );
  const button = host.querySelector("button");
  act(() => button?.click());

  expect(onClick).not.toHaveBeenCalled();
  expect(button?.disabled).toBe(false);
  expect(document.getElementById(button?.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
    "Fork: Ada's Mac is offline",
  );
});
