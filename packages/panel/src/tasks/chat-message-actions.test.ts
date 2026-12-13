// @vitest-environment jsdom

import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { copyingInto, fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { type MessageOffers, useMessageActions } from "./chat-message-actions.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const WORDS = "Ship main tonight.";

const KEY = {
  THREAD: { key: "t" },
  PIN: { key: "p" },
  COPY: { key: "c", metaKey: true },
  COPY_LINK: { key: "C", metaKey: true, shiftKey: true },
  EDIT: { key: "e" },
  UNREAD: { key: "u" },
  RESOLVE: { key: "e" },
  LATER: { key: "h" },
  DELETE: { key: "Backspace", metaKey: true },
} as const satisfies Record<string, KeyboardEventInit>;

const roots: Root[] = [];

let copied: string[] = [];

let leave: () => void = () => undefined;

beforeEach(() => {
  copied = [];
  leave = fakeAppPlatform({ ...QUIET_PANEL, ...copyingInto(copied) });
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  leave();
  document.body.innerHTML = "";
});

function Message(offers: MessageOffers): React.JSX.Element {
  const actions = useMessageActions(offers);

  return createElement(
    "div",
    null,
    createElement("p", actions.contextMenu, WORDS),
    createElement("span", { "data-bar": "" }, actions.bar),
    actions.menu,
  );
}

function draw(offers: MessageOffers): void {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(LinkWorkspaceProvider, { value: "acme" }, createElement(Message, offers)),
      ),
    ),
  );
}

function openContextMenu(): HTMLElement {
  const said = [...document.querySelectorAll("p")].find((each) => each.textContent === WORDS);
  expect(said).toBeDefined();
  act(() => {
    said?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });

  return openMenu();
}

function openMoreMenu(): HTMLElement {
  const more = document.querySelector<HTMLElement>("[data-bar] button[aria-haspopup]");
  expect(more).not.toBeNull();
  act(() => {
    more?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    more?.click();
  });

  return openMenu();
}

function openMenu(): HTMLElement {
  const menu = document.querySelector<HTMLElement>("[role=menu]");
  expect(menu).not.toBeNull();

  return menu ?? document.body;
}

function printed(menu: HTMLElement, label: string): string | undefined {
  const item = [...menu.querySelectorAll<HTMLElement>("[role=menuitem]")].find((each) =>
    each.textContent?.startsWith(label),
  );

  return item?.querySelector(".ui-menu-item-hint")?.textContent ?? undefined;
}

function press(menu: HTMLElement, init: KeyboardEventInit): void {
  const on = menu.contains(document.activeElement) ? document.activeElement : menu;
  act(() => {
    on?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });
}

function offers(): MessageOffers & {
  readonly onThread: () => void;
  readonly onEdit: () => void;
  readonly onMarkUnread: () => void;
} {
  return {
    words: WORDS,
    onThread: vi.fn(),
    onEdit: vi.fn(),
    onMarkUnread: vi.fn(),
    pin: { label: "Pin", onSelect: vi.fn() },
    link: { kind: LINK_DESTINATION.MESSAGE, agentId: "manager-1", messageId: "message-1" },
    later: { held: false, at: undefined, onLater: vi.fn(), onRemove: vi.fn(), mark: undefined },
    deleteThread: { replies: 0, onDelete: vi.fn() },
  };
}

test("the message's right-click menu prints each item's key", () => {
  draw(offers());
  const menu = openContextMenu();

  expect({
    thread: printed(menu, "Reply in thread"),
    pin: printed(menu, "Pin"),
    copy: printed(menu, "Copy"),
    link: printed(menu, "Copy link"),
    edit: printed(menu, "Edit"),
    unread: printed(menu, "Mark as unread"),
    later: printed(menu, "Later"),
    delete: printed(menu, "Delete message"),
  }).toEqual({
    thread: "T",
    pin: "P",
    copy: "⌘C",
    link: "⇧⌘C",
    edit: "E",
    unread: "U",
    later: "H",
    delete: "⌘⌫",
  });
});

test.each([
  ["T replies in thread", KEY.THREAD, "onThread"],
  ["E edits the message", KEY.EDIT, "onEdit"],
  ["U marks the message unread", KEY.UNREAD, "onMarkUnread"],
] as const)("in the open right-click menu, %s", (_, key, door) => {
  const given = offers();
  draw(given);
  press(openContextMenu(), key);

  expect(given[door]).toHaveBeenCalledOnce();
  expect(document.querySelector("[role=menu]")).toBeNull();
});

test("in the open right-click menu, P pins the message", () => {
  const given = offers();
  draw(given);
  press(openContextMenu(), KEY.PIN);

  expect(given.pin?.onSelect).toHaveBeenCalledOnce();
});

test("in the open right-click menu, ⌘C copies the message's words and ⇧⌘C its link", async () => {
  draw(offers());
  press(openContextMenu(), KEY.COPY);
  press(openContextMenu(), KEY.COPY_LINK);
  await act(() => Promise.resolve());

  expect(copied).toHaveLength(2);
  expect(copied[0]).toBe(WORDS);
  expect(copied[1]).toContain("message-1");
});

test("in the open right-click menu, H opens Later's times", () => {
  draw(offers());
  press(openContextMenu(), KEY.LATER);

  expect(
    [...document.querySelectorAll<HTMLElement>("[role=menu]")].some((menu) =>
      [...menu.querySelectorAll("[role=menuitem]")].some((item) =>
        item.textContent?.startsWith("Tomorrow"),
      ),
    ),
  ).toBe(true);
});

test("in the open right-click menu, ⌘⌫ asks before deleting the message", () => {
  draw(offers());
  press(openContextMenu(), KEY.DELETE);

  expect(document.querySelector("[role=alertdialog]")?.textContent).toContain("Delete message");
});

test("the ⋯ menu prints the same keys and they act on the message", () => {
  const given = offers();
  draw(given);
  const menu = openMoreMenu();

  expect(printed(menu, "Pin")).toBe("P");
  expect(printed(menu, "Mark as unread")).toBe("U");
  press(menu, KEY.UNREAD);

  expect(given.onMarkUnread).toHaveBeenCalledOnce();
});

test("a message offering both Edit and Resolve keys E to Resolve alone", () => {
  const given = offers();
  const onResolve = vi.fn();
  draw({ ...given, resolve: { label: "Resolve", onSelect: onResolve } });
  const menu = openContextMenu();

  expect(printed(menu, "Resolve")).toBe("E");
  expect(printed(menu, "Edit")).toBeUndefined();
  press(menu, KEY.RESOLVE);

  expect(onResolve).toHaveBeenCalledOnce();
  expect(given.onEdit).not.toHaveBeenCalled();
});

test("a key the menu does not print does nothing to the message", () => {
  const given = offers();
  draw({ ...given, onThread: undefined, pin: undefined });
  const menu = openContextMenu();
  press(menu, KEY.THREAD);
  press(menu, KEY.PIN);

  expect(document.querySelector("[role=menu]")).not.toBeNull();
});
