// @vitest-environment jsdom

import assert from "node:assert/strict";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { REMIND_TIMES } from "@repo/features/inbox-remind-times";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { installFlagClient } from "../feature-flags.js";
import { fixtureFlagClient } from "../feature-flags-fixture.js";
import { copyingInto, fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import {
  type MessageOffers,
  useChatMarkOffers,
  useMessageActions,
} from "./chat-message-actions.js";
import { ForwardProvider } from "./forward-message.js";

const WORDS = "Ship main tonight.";

const MESSAGE: ManagerChatLiveMessage = {
  id: "message-1",
  seq: 1,
  clientKey: "message-1",
  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
  authorUserId: null,
  authorName: "Release manager",
  text: WORDS,
  attachments: [],
  threadRoot: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: 7_000,
  editedAt: null,
  pinnedAt: null,
  pinnedById: null,
  pinnedByName: null,
};

const KEY = {
  REACT: { key: "r" },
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

const CONTEXT_ONLY = {
  "Add reaction": "R",
  "Reply in thread": "T",
} as const;

const PRINTED = {
  Forward: "F",
  "Pin message": "P",
  Copy: "⌘C",
  "Copy link": "⇧⌘C",
  Edit: "E",
  "Mark as unread": "U",
  Later: "H",
  "Delete message": "⌘⌫",
} as const;

const MENU = {
  RIGHT_CLICK: "right-click",
  MORE: "⋯",
} as const;

type MenuKind = (typeof MENU)[keyof typeof MENU];

const roots: Root[] = [];

let copied: string[] = [];

let leave: () => void = () => undefined;

let flagsOff: () => void = () => undefined;

beforeEach(() => {
  copied = [];
  leave = fakeAppPlatform({ ...QUIET_PANEL, ...copyingInto(copied) });
  flagsOff = installFlagClient(fixtureFlagClient([FEATURE_FLAG.MESSAGE_FORWARDING]));
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  leave();
  flagsOff();
  document.body.innerHTML = "";
});

interface Doors {
  readonly onThread: () => void;
  readonly onEdit: () => void;
  readonly onMarkUnread: () => void;
  readonly react: () => void;
  readonly pin: () => void;
}

function Message({ offers, doors }: { offers: MessageOffers; doors: Doors }): React.JSX.Element {
  const marks = useChatMarkOffers(MESSAGE, doors.react, doors.pin);
  const actions = useMessageActions({ ...marks, ...offers });

  return createElement(
    "div",
    null,
    createElement("p", actions.contextMenu, WORDS),
    createElement("span", { "data-bar": "" }, actions.bar),
    actions.menu,
  );
}

function doorsOf(): Doors {
  return {
    onThread: vi.fn(),
    onEdit: vi.fn(),
    onMarkUnread: vi.fn(),
    react: vi.fn(),
    pin: vi.fn(),
  };
}

function offersOf(doors: Doors): MessageOffers {
  return {
    words: WORDS,
    onThread: doors.onThread,
    onEdit: doors.onEdit,
    onMarkUnread: doors.onMarkUnread,
    link: { kind: LINK_DESTINATION.MESSAGE, agentId: "manager-1", messageId: "message-1" },
    later: { held: false, at: undefined, onLater: vi.fn(), onRemove: vi.fn(), mark: undefined },
    deleteThread: { replies: 0, onDelete: vi.fn() },
  };
}

function draw(doors: Doors, offers: MessageOffers = offersOf(doors)): void {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(
          LinkWorkspaceProvider,
          { value: "acme" },
          createElement(ForwardProvider, {
            readerId: undefined,
            children: createElement(Message, { offers, doors }),
          }),
        ),
      ),
    ),
  );
}

function openMenu(kind: MenuKind): HTMLElement {
  if (kind === MENU.RIGHT_CLICK) {
    const said = [...document.querySelectorAll("p")].find((each) => each.textContent === WORDS);
    expect(said).toBeDefined();
    act(() => {
      said?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
  } else {
    const more = document.querySelector<HTMLElement>(
      '[data-bar] button[aria-label="Message actions"]',
    );

    expect(more).not.toBeNull();
    act(() => {
      more?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      more?.click();
    });
  }

  const menu = document.querySelector<HTMLElement>("[role=menu]");
  expect(menu).not.toBeNull();

  return menu ?? document.body;
}

function itemOf(menu: HTMLElement, label: string): HTMLElement | undefined {
  return [...menu.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
    (each) => each.querySelector(".ui-menu-item-label")?.textContent === label,
  );
}

function printed(menu: HTMLElement, label: string): string | undefined {
  return itemOf(menu, label)?.querySelector(".ui-menu-item-hint")?.textContent ?? undefined;
}

function press(menu: HTMLElement, init: KeyboardEventInit): void {
  const on = menu.contains(document.activeElement) ? document.activeElement : menu;
  act(() => {
    on?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });
}

const BOTH_MENUS = [MENU.RIGHT_CLICK, MENU.MORE] as const;

function keysIn(menu: HTMLElement, labels: readonly string[]): Record<string, string | undefined> {
  return Object.fromEntries(labels.map((label) => [label, printed(menu, label)]));
}

test("the right-click menu prints each item's key and offers reactions through Add reaction alone", () => {
  draw(doorsOf());
  const menu = openMenu(MENU.RIGHT_CLICK);

  expect(keysIn(menu, Object.keys({ ...CONTEXT_ONLY, ...PRINTED }))).toEqual({
    ...CONTEXT_ONLY,
    ...PRINTED,
  });
  expect(itemOf(menu, "Thumbs up")).toBeUndefined();
  expect(itemOf(menu, "Thumbs down")).toBeUndefined();
});

test.each(BOTH_MENUS)("without the message-forwarding flag, the %s menu has no Forward", (kind) => {
  flagsOff();
  draw(doorsOf());

  const menu = openMenu(kind);
  expect(itemOf(menu, "Copy")).toBeDefined();
  expect(itemOf(menu, "Forward")).toBeUndefined();
});

test("the ⋯ menu prints the same keys and leaves Add reaction and Reply in thread to the bar beside it", () => {
  draw(doorsOf());
  const menu = openMenu(MENU.MORE);

  expect(keysIn(menu, Object.keys(PRINTED))).toEqual(PRINTED);
  expect(itemOf(menu, "Add reaction")).toBeUndefined();
  expect(itemOf(menu, "Reply in thread")).toBeUndefined();
  expect(document.querySelector('[data-bar] button[aria-label="Forward"]')).toBeNull();
});

test("in the open right-click menu, T replies in thread", () => {
  const doors = doorsOf();
  draw(doors);
  press(openMenu(MENU.RIGHT_CLICK), KEY.THREAD);

  expect(doors.onThread).toHaveBeenCalledOnce();
});

test("in the open right-click menu, R opens the reaction picker", () => {
  draw(doorsOf());
  const menu = openMenu(MENU.RIGHT_CLICK);
  press(menu, KEY.REACT);

  expect(itemOf(menu, "Add reaction")?.getAttribute("aria-expanded")).toBe("true");
});

test("in the open ⋯ menu, R and T do nothing to the message", () => {
  const doors = doorsOf();
  draw(doors);
  const menu = openMenu(MENU.MORE);
  press(menu, KEY.REACT);
  press(menu, KEY.THREAD);

  expect(doors.onThread).not.toHaveBeenCalled();
  expect(document.querySelector("[role=menu]")).not.toBeNull();
  expect(document.querySelector("[role=dialog]")).toBeNull();
});

test.each(
  BOTH_MENUS.flatMap((kind) =>
    (
      [
        ["E edits the message", KEY.EDIT, "onEdit"],
        ["U marks the message unread", KEY.UNREAD, "onMarkUnread"],
        ["P pins the message", KEY.PIN, "pin"],
      ] as const
    ).map(([named, key, door]) => [kind, named, key, door] as const),
  ),
)("in the open %s menu, %s", (kind, _, key, door) => {
  const doors = doorsOf();
  draw(doors);
  press(openMenu(kind), key);

  expect(doors[door]).toHaveBeenCalledOnce();
  expect(document.querySelector("[role=menu]")).toBeNull();
});

test.each(BOTH_MENUS)(
  "in the open %s menu, ⌘C copies the message's words and ⇧⌘C its link",
  async (kind) => {
    draw(doorsOf());
    press(openMenu(kind), KEY.COPY);
    press(openMenu(kind), KEY.COPY_LINK);
    await act(() => Promise.resolve());

    expect(copied).toHaveLength(2);
    expect(copied[0]).toBe(WORDS);
    expect(copied[1]).toContain("message-1");
  },
);

test("the menu's Copy puts the message's rich text and its plain words on the clipboard", async () => {
  const written: unknown[] = [];
  leave();
  leave = fakeAppPlatform({
    ...QUIET_PANEL,
    copyRich: async (rich) => void written.push(rich),
  });
  const doors = doorsOf();
  draw(doors, { ...offersOf(doors), words: "Ship **main**" });
  const menu = openMenu(MENU.MORE);
  act(() => itemOf(menu, "Copy")?.click());
  await act(() => Promise.resolve());

  expect(written).toEqual([
    { html: expect.stringContaining("Ship <strong>main</strong>"), text: "Ship main" },
  ]);
});

test.each(BOTH_MENUS)("a message works out Later's times only once its %s menu opens", (kind) => {
  const timed = REMIND_TIMES.map((time) => vi.spyOn(time, "at"));
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  draw(doorsOf());

  for (const at of timed) expect(at).not.toHaveBeenCalled();
  openMenu(kind);

  for (const at of timed) expect(at).toHaveBeenCalled();
});

test.each(BOTH_MENUS)("in the open %s menu, H opens Later's times", (kind) => {
  draw(doorsOf());
  press(openMenu(kind), KEY.LATER);

  expect(
    [...document.querySelectorAll<HTMLElement>("[role=menu]")].some((menu) =>
      [...menu.querySelectorAll("[role=menuitem]")].some((item) =>
        item.textContent?.startsWith("Tomorrow"),
      ),
    ),
  ).toBe(true);
});

test.each(BOTH_MENUS)("in the open %s menu, ⌘⌫ asks before deleting the message", (kind) => {
  draw(doorsOf());
  press(openMenu(kind), KEY.DELETE);

  expect(document.querySelector("[role=alertdialog]")?.textContent).toContain("Delete message");
});

test.each(BOTH_MENUS)(
  "a %s menu offering both Edit and Resolve keys E to Resolve alone",
  (kind) => {
    const doors = doorsOf();
    const onResolve = vi.fn();
    draw(doors, { ...offersOf(doors), resolve: { label: "Resolve", onSelect: onResolve } });
    const menu = openMenu(kind);

    expect(printed(menu, "Resolve")).toBe("E");
    expect(printed(menu, "Edit")).toBeUndefined();
    press(menu, KEY.RESOLVE);

    expect(onResolve).toHaveBeenCalledOnce();
    expect(doors.onEdit).not.toHaveBeenCalled();
  },
);

test("a key the menu does not print does nothing to the message", () => {
  const doors = doorsOf();
  draw(doors, { ...offersOf(doors), onThread: undefined });
  const menu = openMenu(MENU.RIGHT_CLICK);
  press(menu, KEY.THREAD);

  expect(document.querySelector("[role=menu]")).not.toBeNull();
});

function buttonIn(scope: string, label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(`${scope} button[aria-label="${label}"]`);

  assert.ok(found, `No ${label} button in ${scope}`);

  return found;
}

async function pressIn(scope: string, label: string): Promise<void> {
  act(() => buttonIn(scope, label).click());
  await settle();
}

test("a skin tone picked for a reaction is sent, and the quick reaction then wears and sends it", async () => {
  await Promise.all([
    import("@repo/features/emoji-data"),
    import("@repo/features/slack-emoji-names"),
  ]);

  const doors = doorsOf();
  draw(doors);
  await settle();
  expect(buttonIn("[data-bar]", "Thumbs up").textContent).toBe("👍");

  await pressIn("[data-bar]", "Add reaction");
  await pressIn('[aria-label="Quick reactions"]', "thumbs up");
  expect(doors.react).not.toHaveBeenCalled();

  await pressIn("[role=toolbar]", "Medium skin tone");

  const toned = {
    messageId: MESSAGE.id,
    kind: "thumbsup::skin-tone-4",
    reacted: true,
    emoji: "👍🏽",
  };

  await vi.waitFor(() => expect(doors.react).toHaveBeenCalledExactlyOnceWith(toned));
  expect(buttonIn("[data-bar]", "Thumbs up").textContent).toBe("👍🏽");

  await pressIn("[data-bar]", "Thumbs up");
  expect(doors.react).toHaveBeenCalledTimes(2);
  expect(doors.react).toHaveBeenLastCalledWith(toned);
});
