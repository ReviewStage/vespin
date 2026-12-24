// @vitest-environment jsdom

import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { withQueryClient } from "../../testing/copy-feedback.js";
import { AdminShell } from "./admin-shell.js";
import { ADMIN_PLACES } from "./places.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const ACCOUNT = { name: "Dana", email: "dana@example.com", image: undefined };

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 390, 844),
  );
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function button(name: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>("button")].find(
    (each) => each.getAttribute("aria-label") === name || each.textContent?.includes(name),
  );

  if (found === undefined) throw new Error(`No ${name} button`);

  return found;
}

function pressEscape(target: Element, init: KeyboardEventInit = {}): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...init }),
    );
  });
}

function drawerOpen(): boolean {
  return document.querySelector("[data-sidebar-overlay=open]") !== null;
}

function openDrawer(): void {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const active = ADMIN_PLACES[0]?.tab;

  if (active === undefined) throw new Error("No admin places");
  act(() =>
    root?.render(
      withQueryClient(
        createElement(AdminShell, {
          active,
          hidden: false,
          account: ACCOUNT,
          onToggleHidden: () => undefined,
          onNavigate: () => undefined,
          onSignOut: async () => undefined,
          children: null,
        }),
      ),
    ),
  );
  act(() => button("Show sidebar").click());
  expect(drawerOpen()).toBe(true);
}

test("Escape with the account menu open leaves the admin drawer open", () => {
  openDrawer();
  act(() => button("Dana").click());
  const layer = document.querySelector('[role="menu"], [role="dialog"]');
  const focused = document.activeElement;

  if (layer === null || focused === null) throw new Error("No account menu");
  expect(layer.contains(focused)).toBe(true);

  pressEscape(focused);
  expect(drawerOpen()).toBe(true);
});

test("the account menu's heading keeps the member's face, name, and email out of session replay", () => {
  openDrawer();
  act(() => button("Dana").click());
  const heading = document.querySelector('[role="menu"] .ui-menu-identity');

  if (heading === null) throw new Error("No account heading");

  const masked = [...heading.querySelectorAll(`.${REPLAY_PRIVATE}`)];

  expect(masked.some((part) => part.querySelector(".ui-avatar") !== null)).toBe(true);
  expect(masked.map((part) => part.textContent)).toEqual(
    expect.arrayContaining([ACCOUNT.name, ACCOUNT.email]),
  );
});

test("an Escape that is composing or already handled leaves the admin drawer open", () => {
  openDrawer();
  const within = button("Dana");

  pressEscape(within, { isComposing: true });
  expect(drawerOpen()).toBe(true);

  const handle = (event: Event) => event.preventDefault();
  within.addEventListener("keydown", handle);
  pressEscape(within);
  expect(drawerOpen()).toBe(true);

  within.removeEventListener("keydown", handle);
  pressEscape(within);
  expect(drawerOpen()).toBe(false);
});
