// @vitest-environment jsdom

import {
  act,
  cloneElement,
  createElement,
  createRef,
  Fragment,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { IconButton } from "../button/button.js";
import { INLINE_REF_LOOK, InlineRef } from "../inline-ref/inline-ref.js";
import { OneLine } from "../one-line/one-line.js";
import { useRovingKeys } from "../roving-keys/roving-keys.js";
import { TextLink } from "../text-link/text-link.js";
import {
  useVirtualRuns,
  VIRTUAL_ROWS_ANCHOR,
  VirtualRows,
  type VirtualRowsHandle,
  type VirtualRuns,
} from "../virtual-rows/virtual-rows.js";
import {
  LIST_ROW_ACTIONS,
  LIST_ROW_CURRENT,
  LIST_ROW_LEAD,
  LIST_ROW_META,
  List,
  ListRow,
} from "./list-row.js";
import type { ListRowHint } from "./list-row-hint.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const MEMBERS = [
  { id: "ada", name: "Ada Lovelace", role: "Owner" },
  { id: "grace", name: "Grace Hopper", role: "Admin" },
] as const;

const ignore = () => undefined;

const roots: Root[] = [];

beforeEach(() => {
  standInResizeObserver();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function draw(element: React.ReactElement): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(element));

  return container;
}

function glyph(): React.ReactElement {
  return createElement("svg");
}

function Members(): React.JSX.Element {
  const [open, setOpen] = useState<string | undefined>(undefined);
  const [heard, setHeard] = useState<string[]>([]);

  return createElement(
    "div",
    null,
    createElement(List, {
      label: "Members",
      children: MEMBERS.map((member) =>
        createElement(ListRow, {
          key: member.id,
          leading: glyph(),
          title: member.name,
          description: `${member.id}@example.com`,
          meta: member.role,
          current: open === member.id ? LIST_ROW_CURRENT.ITEM : undefined,
          onPress: () => {
            setOpen(member.id);
            setHeard((all) => [...all, `open ${member.id}`]);
          },
          actions: createElement(IconButton, {
            icon: glyph(),
            label: `More for ${member.id}`,
            onClick: () => setHeard((all) => [...all, `more ${member.id}`]),
          }),
        }),
      ),
    }),
    createElement("output", null, heard.join(",")),
  );
}

function button(within: HTMLElement, name: string): HTMLButtonElement {
  const found = [...within.querySelectorAll("button")].find(
    (candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent) === name,
  );

  if (found === undefined) throw new Error(`No button named ${name}`);

  return found;
}

function press(target: HTMLElement): void {
  act(() => target.click());
}

function tabStops(within: HTMLElement): HTMLButtonElement[] {
  return [...within.querySelectorAll<HTMLButtonElement>(".ui-list button")].filter(
    (each) => each.tabIndex >= 0 && !each.disabled,
  );
}

function key(name: string, held: KeyboardEventInit = {}): void {
  const target = document.activeElement ?? document.body;
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...held }),
    );
  });
}

function walked(names: readonly string[], off: readonly string[] = []): React.ReactElement {
  return createElement(List, {
    label: "Places",
    children: names.map((name) =>
      createElement(ListRow, {
        key: name,
        title: name,
        disabled: off.includes(name),
        onPress: ignore,
      }),
    ),
  });
}

function Unavailable({ names }: { names: readonly string[] }): React.JSX.Element {
  const [off, setOff] = useState<readonly string[]>([]);

  return createElement(
    Fragment,
    null,
    walked(names, off),
    ...names.map((name) =>
      createElement(
        "button",
        { key: name, type: "button", onClick: () => setOff((all) => [...all, name]) },
        `Turn off ${name}`,
      ),
    ),
  );
}

test("a row's press and its acts are separate buttons in its item, neither inside the other", () => {
  const container = draw(createElement(Members));
  const buttons = [...container.querySelectorAll("button")];
  expect(buttons.length).toBe(4);

  for (const each of buttons) {
    expect(each.parentElement?.closest("button")).toBeNull();
  }

  const row = button(container, "Ada Lovelaceada@example.comOwner");
  const more = button(container, "More for ada");
  expect(row.closest("li")).toBe(more.closest("li"));
  expect(container.querySelector("ul")?.getAttribute("aria-label")).toBe("Members");
});

test("a chip or link in a pressing row's title, description, or foot is drawn but not pressed, so the row's press holds no press inside it", () => {
  const heard: string[] = [];

  const chip = (label: string) =>
    createElement(InlineRef, {
      look: INLINE_REF_LOOK.PILL,
      label,
      onPress: () => heard.push(label),
    });

  const container = draw(
    createElement(List, {
      label: "Threads",
      children: createElement(ListRow, {
        title: createElement(Fragment, null, "Ask ", chip("Grace Hopper")),
        description: createElement(Fragment, null, "Ping ", chip("Digest")),
        foot: createElement(
          Fragment,
          null,
          "Sent ",
          chip("plan.pdf"),
          " from ",
          createElement(TextLink, {
            href: "https://example.com/plan",
            onClick: () => heard.push("link"),
            children: "the plan",
          }),
        ),
        onPress: () => heard.push("row"),
      }),
    }),
  );

  const presses = container.querySelectorAll("button, a, [role=button]");
  expect(presses.length).toBe(1);
  expect(presses[0]?.textContent).toContain("Grace Hopper");
  expect(presses[0]?.textContent).toContain("Digest");
  expect(presses[0]?.textContent).toContain("plan.pdf");
  expect(presses[0]?.textContent).toContain("the plan");
  press(button(container, presses[0]?.textContent ?? ""));
  expect(heard).toEqual(["row"]);
});

test("a row's acts are a group named by its title, so a reader hears which row's they are", () => {
  const container = draw(createElement(Members));
  const group = button(container, "More for grace").closest('[role="group"]');
  const named = document.getElementById(group?.getAttribute("aria-labelledby") ?? "");
  expect(named?.textContent).toBe("Grace Hopper");
});

test("pressing an act does not press its row, and pressing a row opens it", () => {
  const container = draw(createElement(Members));
  press(button(container, "More for ada"));
  press(button(container, "Grace Hoppergrace@example.comAdmin"));
  expect(container.querySelector("output")?.textContent).toBe("more ada,open grace");
});

test("metadata holding a press of its own stands beside the row's press: its control answers alone, and a press elsewhere on it opens the row", () => {
  const heard: string[] = [];

  const container = draw(
    createElement(List, {
      label: "Automations",
      children: createElement(ListRow, {
        title: "Nightly sweep",
        onPress: () => heard.push("open sweep"),
        metaPresses: true,
        meta: createElement(
          "span",
          null,
          createElement(IconButton, {
            icon: glyph(),
            label: "Open Release manager",
            onClick: () => heard.push("open manager"),
          }),
          createElement("span", { className: "when" }, "Next: Mon"),
        ),
      }),
    }),
  );

  const manager = button(container, "Open Release manager");
  expect(manager.parentElement?.closest("button")).toBeNull();
  press(manager);

  const when = container.querySelector<HTMLElement>(".when");

  if (when === null) throw new Error("No metadata drawn");
  press(when);

  expect(heard).toEqual(["open manager", "open sweep"]);
});

test("the open row is announced as current, and only it", () => {
  const container = draw(createElement(Members));
  const ada = button(container, "Ada Lovelaceada@example.comOwner");
  expect(ada.getAttribute("aria-current")).toBeNull();
  press(ada);
  expect(ada.getAttribute("aria-current")).toBe("true");
  expect(container.querySelectorAll("[aria-current]").length).toBe(1);
});

test("a row that opens from a key says the key on its press, its drawn chord hidden from a reader", () => {
  const container = draw(
    createElement(List, {
      label: "Managers",
      children: createElement(ListRow, {
        title: "Chief of Staff",
        onPress: ignore,
        shortcut: { chord: createElement("kbd", null, "H"), keys: "Control+Shift+H" },
      }),
    }),
  );

  const row = button(container, "Chief of Staff");
  expect(row.getAttribute("aria-keyshortcuts")).toBe("Control+Shift+H");
  expect(container.querySelector("kbd")?.closest('[aria-hidden="true"]')).not.toBeNull();
});

test("a row reads as its words, title first, its leading mark hidden from a reader", () => {
  const container = draw(createElement(Members));
  const row = button(container, "Ada Lovelaceada@example.comOwner");
  expect(row.querySelector("svg")?.closest('[aria-hidden="true"]')).not.toBeNull();
  expect([row.getAttribute("aria-label"), row.getAttribute("aria-labelledby")]).toEqual([
    null,
    null,
  ]);
});

test("a row whose metadata ends its title's line reads it after the title and before the line under it, as a mail app's row is read", () => {
  const container = draw(
    createElement(List, {
      label: "Members",
      children: createElement(ListRow, {
        title: "Ada Lovelace",
        description: "ada@example.com",
        meta: "Owner",
        metaAt: LIST_ROW_META.TITLE,
        onPress: () => undefined,
      }),
    }),
  );

  expect(button(container, "Ada LovelaceOwnerada@example.com")).toBeTruthy();
});

test("a row's lead stands on the line under its title, before the description's words, its glyph hidden from a reader and its whole name read though it is drawn cut short", () => {
  const container = draw(
    createElement(List, {
      label: "Threads",
      children: createElement(ListRow, {
        title: "Retry the webhook?",
        description: "Choice · 2 options",
        lead: { icon: glyph(), label: "Billing usage alerts for every workspace" },
        meta: "2h",
        metaAt: LIST_ROW_META.TITLE,
        onPress: () => undefined,
      }),
    }),
  );

  const row = button(
    container,
    "Retry the webhook?2hBilling usage alerts for every workspaceChoice · 2 options",
  );

  const lead = row.querySelector(".ui-list-row-lead");
  expect(lead?.querySelector("svg")?.closest('[aria-hidden="true"]')).not.toBeNull();
});

test("a row's lead may stand on a line of its own over its title, read first with the time at its end, then the title, then the description", () => {
  const container = draw(
    createElement(List, {
      label: "Threads",
      children: createElement(ListRow, {
        title: "Retry the webhook?",
        description: "Choice · 2 options",
        lead: { icon: glyph(), label: "Billing usage alerts for every workspace" },
        leadAt: LIST_ROW_LEAD.ABOVE,
        meta: "2h",
        metaAt: LIST_ROW_META.TITLE,
        onPress: () => undefined,
      }),
    }),
  );

  const row = button(
    container,
    "Billing usage alerts for every workspace2hRetry the webhook?Choice · 2 options",
  );

  const lead = row.querySelector(".ui-list-row-lead");
  expect(lead?.querySelector("svg")?.closest('[aria-hidden="true"]')).not.toBeNull();
});

test("a row's lead may lead its description in plain words, read before the description after a middle dot", () => {
  const container = draw(
    createElement(List, {
      label: "Runs",
      children: createElement(ListRow, {
        title: "Fix the flaky test",
        description: "Finished",
        lead: { icon: glyph(), label: "Nightly flaky-test sweep" },
        leadAt: LIST_ROW_LEAD.INLINE,
        meta: "2h",
        onPress: () => undefined,
      }),
    }),
  );

  const row = button(container, "Fix the flaky testNightly flaky-test sweep · Finished2h");
  const lead = row.querySelector(".ui-list-row-lead");
  expect(lead?.querySelector("svg")?.closest('[aria-hidden="true"]')).not.toBeNull();
});

test("a row whose lead stands on a line of its own draws it with no description under it", () => {
  const container = draw(
    createElement(List, {
      label: "Threads",
      children: createElement(ListRow, {
        title: "Retry the webhook?",
        lead: { icon: glyph(), label: "Billing usage alerts" },
        leadAt: LIST_ROW_LEAD.ABOVE,
        onPress: () => undefined,
      }),
    }),
  );

  expect(button(container, "Billing usage alertsRetry the webhook?")).toBeTruthy();
});

test("Tab meets the list's one row, then each row's acts, the other rows left to the arrows", () => {
  const container = draw(createElement(Members));

  const order = [
    "Ada Lovelaceada@example.comOwner",
    "More for ada",
    "Grace Hoppergrace@example.comAdmin",
    "More for grace",
  ].map((name) => button(container, name));

  expect([...container.querySelectorAll("button")]).toEqual(order);
  expect(tabStops(container)).toEqual([order[0], order[1], order[3]]);
});

test("Tab enters a list once, at its first row, and comes back to the row it left", () => {
  const container = draw(walked(["Inbox", "Tasks", "Board"]));
  expect(tabStops(container)).toEqual([button(container, "Inbox")]);
  act(() => button(container, "Inbox").focus());
  key("ArrowDown");
  expect(document.activeElement).toBe(button(container, "Tasks"));
  expect(tabStops(container)).toEqual([button(container, "Tasks")]);
});

test("↑↓ step between rows, Home and End go to the first and the last", () => {
  const container = draw(walked(["Inbox", "Tasks", "Board", "Automations"]));
  act(() => button(container, "Inbox").focus());

  const visited = ["ArrowDown", "ArrowDown", "ArrowUp", "End", "Home"].map((name) => {
    key(name);

    return document.activeElement?.textContent;
  });

  expect(visited).toEqual(["Tasks", "Board", "Tasks", "Automations", "Inbox"]);
});

test("an arrow steps to a row and says its key, and a row focused and pressed is no step", () => {
  const stepped: string[] = [];

  const container = draw(
    createElement(List, {
      label: "Threads",
      onStepTo: (placeKey: string) => stepped.push(placeKey),
      children: ["Inbox", "Tasks", "Board"].map((name) =>
        createElement(ListRow, { key: name, title: name, placeKey: name, onPress: ignore }),
      ),
    }),
  );

  act(() => button(container, "Inbox").focus());
  key("ArrowDown");

  act(() => button(container, "Board").focus());
  press(button(container, "Board"));

  expect(stepped).toEqual(["Tasks"]);
});

test("the arrows wrap from the last row to the first and back", () => {
  const container = draw(walked(["Inbox", "Tasks", "Board"]));
  act(() => button(container, "Board").focus());
  key("ArrowDown");
  expect(document.activeElement).toBe(button(container, "Inbox"));
  key("ArrowUp");
  expect(document.activeElement).toBe(button(container, "Board"));
});

test("an unavailable row is stepped over and is never the Tab stop", () => {
  const container = draw(walked(["Inbox", "Tasks", "Board", "Automations"], ["Inbox", "Board"]));
  expect(tabStops(container)).toEqual([button(container, "Tasks")]);
  act(() => button(container, "Tasks").focus());
  key("ArrowDown");
  expect(document.activeElement).toBe(button(container, "Automations"));
  key("ArrowDown");
  expect(document.activeElement).toBe(button(container, "Tasks"));
  key("Home");
  expect(document.activeElement).toBe(button(container, "Tasks"));
});

test("the Tab stop moves on when its row turns unavailable", async () => {
  const container = draw(createElement(Unavailable, { names: ["Inbox", "Tasks", "Board"] }));
  expect(tabStops(container)).toEqual([button(container, "Inbox")]);
  await act(async () => button(container, "Turn off Inbox").click());
  expect(tabStops(container)).toEqual([button(container, "Tasks")]);
});

test("an arrow held with ⌘, ⌥, Ctrl, or ⇧ is left to the app's own shortcut", () => {
  const heard: string[] = [];

  const container = draw(
    createElement(
      "div",
      { onKeyDown: (event: React.KeyboardEvent) => heard.push(String(event.defaultPrevented)) },
      walked(["Inbox", "Tasks", "Board"]),
    ),
  );

  act(() => button(container, "Inbox").focus());

  for (const held of ["metaKey", "altKey", "ctrlKey", "shiftKey"] as const) {
    key("ArrowDown", { [held]: true });
  }

  expect(document.activeElement).toBe(button(container, "Inbox"));
  expect(heard).toEqual(["false", "false", "false", "false"]);
});

test("a row that says its own Tab stop is left out of the arrows' walk", () => {
  const container = draw(
    createElement(List, {
      label: "Tools",
      children: ["create_issue", "list_issues"].map((name) =>
        createElement(ListRow, { key: name, title: name, tabbable: false, onPress: ignore }),
      ),
    }),
  );

  expect(tabStops(container)).toEqual([]);
  act(() => button(container, "create_issue").focus());
  key("ArrowDown");
  expect(document.activeElement).toBe(button(container, "create_issue"));
});

function Rail(): React.JSX.Element {
  const roving = useRovingKeys<HTMLDivElement>();

  return createElement(
    "div",
    roving,
    ...[
      ["Inbox", "Tasks"],
      ["General", "Launch"],
    ].map((names, at) =>
      createElement(List, {
        key: at,
        label: `Group ${at + 1}`,
        joinsWalk: true,
        children: names.map((name) =>
          createElement(ListRow, { key: name, title: name, onPress: ignore }),
        ),
      }),
    ),
  );
}

test("lists that join the walk of a box around them are one Tab stop the arrows walk from list to list", () => {
  const container = draw(createElement(Rail));
  expect(tabStops(container)).toEqual([button(container, "Inbox")]);
  act(() => button(container, "Tasks").focus());
  key("ArrowDown");
  expect(document.activeElement).toBe(button(container, "General"));
  expect(tabStops(container)).toEqual([button(container, "General")]);
  key("End");
  expect(document.activeElement).toBe(button(container, "Launch"));
  key("ArrowDown");
  expect(document.activeElement).toBe(button(container, "Inbox"));
});

test("a row that opens nothing is no control, its acts still are", () => {
  const container = draw(
    createElement(List, {
      label: "Runs",
      children: createElement(ListRow, {
        title: "Nightly review",
        meta: "2h ago",
        actions: createElement(IconButton, { icon: glyph(), label: "Run again" }),
      }),
    }),
  );

  expect(
    [...container.querySelectorAll("button")].map((each) => each.getAttribute("aria-label")),
  ).toEqual(["Run again"]);
  expect(container.querySelector("li")?.textContent).toBe("Nightly review2h ago");
});

test("a row that opens nothing is still announced as current", () => {
  const container = draw(
    createElement(List, {
      label: "Runs",
      children: createElement(ListRow, {
        title: "Running review",
        current: LIST_ROW_CURRENT.ITEM,
      }),
    }),
  );

  const current = container.querySelector('[aria-current="true"]');
  expect(current?.textContent).toBe("Running review");
});

test("focus is handed back to a row's press through its ref", () => {
  let row: HTMLElement | null = null;

  const container = draw(
    createElement(List, {
      label: "Members",
      children: createElement(ListRow, {
        ref: (element: HTMLElement | null) => {
          row = element;
        },
        title: "Ada Lovelace",
        onPress: () => undefined,
      }),
    }),
  );

  act(() => row?.focus());
  expect(document.activeElement).toBe(button(container, "Ada Lovelace"));
});

test("a row that opens nothing hands its item to its ref", () => {
  let row: HTMLElement | null = null;

  const container = draw(
    createElement(List, {
      label: "Members",
      children: createElement(ListRow, {
        ref: (element: HTMLElement | null) => {
          row = element;
        },
        title: "Ada Lovelace",
      }),
    }),
  );

  expect(row).toBe(container.querySelector("li"));
});

test("a key pressed on a row reaches its handler", () => {
  const heard: string[] = [];

  const container = draw(
    createElement(List, {
      label: "Members",
      children: createElement(ListRow, {
        title: "Ada Lovelace",
        onPress: () => undefined,
        onKeyDown: (event) => heard.push(`key ${event.key}`),
        actions: createElement(IconButton, { icon: glyph(), label: "More for ada" }),
      }),
    }),
  );

  act(() => {
    button(container, "Ada Lovelace").dispatchEvent(
      new KeyboardEvent("keydown", { key: "j", bubbles: true }),
    );
  });
  expect(heard).toEqual(["key j"]);
});

function Folding(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [heard, setHeard] = useState<string[]>([]);

  const child = createElement(ListRow, {
    key: "child",
    title: "Child",
    depth: 1,
    onPress: ignore,
  });

  return createElement(
    "div",
    null,
    createElement(List, {
      label: "Tasks",
      children: [
        createElement(ListRow, {
          key: "parent",
          title: "Parent",
          onPress: () => setHeard((all) => [...all, "open parent"]),
          fold: {
            open,
            onOpenChange: (asked: boolean) => {
              setOpen(asked);
              setHeard((all) => [...all, asked ? "unfold" : "fold"]);
            },
            onOpenAll: (asked: boolean) => {
              setOpen(asked);
              setHeard((all) => [...all, asked ? "unfold all" : "fold all"]);
            },
            label: "Child tasks of Parent",
          },
        }),
        ...(open ? [child] : []),
      ],
    }),
    createElement("output", null, heard.join(",")),
  );
}

test("a row's fold is a control beside its press, saying whether its rows stand open, pressed without opening the row, and moved by → and ← on the row", () => {
  const container = draw(createElement(Folding));
  const fold = button(container, "Child tasks of Parent");
  expect(fold.closest("button")?.parentElement?.closest("button")).toBeNull();
  expect(fold.getAttribute("aria-expanded")).toBe("false");
  press(fold);
  expect(fold.getAttribute("aria-expanded")).toBe("true");
  expect(button(container, "Child").closest("li")).not.toBeNull();
  act(() => button(container, "Parent").focus());
  key("ArrowRight");
  key("ArrowLeft");
  expect(fold.getAttribute("aria-expanded")).toBe("false");
  expect(container.querySelector("output")?.textContent).toBe("unfold,fold");
});

test("an Option-press of a row's fold, or Option with → and ← on the row, folds every row like it rather than this one alone", () => {
  const container = draw(createElement(Folding));
  const fold = button(container, "Child tasks of Parent");
  act(() => {
    fold.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, altKey: true }));
  });
  expect(fold.getAttribute("aria-expanded")).toBe("true");
  act(() => button(container, "Parent").focus());
  key("ArrowRight", { altKey: true });
  key("ArrowLeft", { altKey: true });
  press(fold);
  expect(container.querySelector("output")?.textContent).toBe(
    "unfold all,unfold all,fold all,unfold",
  );
});

test("a nested row is read at its level and its place among the rows under the same parent, its parent at the top level among the rows there", () => {
  const nested = (title: string, depth: number, position: number) =>
    createElement(ListRow, {
      key: title,
      title,
      depth,
      nest: { position, size: 2 },
      onPress: ignore,
    });

  const container = draw(
    createElement(List, {
      label: "Tasks",
      children: [
        nested("Parent", 0, 1),
        nested("First child", 1, 1),
        nested("Second child", 1, 2),
        nested("Other", 0, 2),
      ],
    }),
  );

  const read = [...container.querySelectorAll("li")].map(
    (item) =>
      `${item.querySelector("button")?.textContent}: level ${item.getAttribute("aria-level")}, ${item.getAttribute("aria-posinset")} of ${item.getAttribute("aria-setsize")}`,
  );

  expect(read).toEqual([
    "Parent: level 1, 1 of 2",
    "First child: level 2, 1 of 2",
    "Second child: level 2, 2 of 2",
    "Other: level 1, 2 of 2",
  ]);
});

test("a row that opens nothing hears no keys, not even its acts'", () => {
  const heard: string[] = [];

  const container = draw(
    createElement(List, {
      label: "Members",
      children: createElement(ListRow, {
        title: "Ada Lovelace",
        onKeyDown: (event) => heard.push(`key ${event.key}`),
        actions: createElement(IconButton, { icon: glyph(), label: "More for ada" }),
      }),
    }),
  );

  act(() => {
    button(container, "More for ada").dispatchEvent(
      new KeyboardEvent("keydown", { key: "j", bubbles: true }),
    );
  });
  expect(heard).toEqual([]);
});

test("a row current as the page shown beside the list is announced as the page", () => {
  const container = draw(
    createElement(List, {
      label: "Inbox items",
      children: createElement(ListRow, {
        title: "Review the release",
        current: LIST_ROW_CURRENT.PAGE,
        onPress: () => undefined,
      }),
    }),
  );

  expect(button(container, "Review the release").getAttribute("aria-current")).toBe("page");
});

const SayingHint: ListRowHint = ({ label, children }) => {
  const [shown, setShown] = useState(false);

  return createElement(
    "div",
    null,
    cloneElement(children, { onFocus: () => setShown(true), onBlur: () => setShown(false) }),
    shown ? createElement("output", null, label) : null,
  );
};

test("the app's hint hung from a row's press raises its words while the press holds the keyboard, and the press still opens the row", () => {
  const heard: string[] = [];

  const container = draw(
    createElement(List, {
      label: "Inbox items",
      children: createElement(ListRow, {
        title: "Review the release",
        meta: "2h",
        hint: { Hint: SayingHint, label: "Review the release" },
        onPress: () => heard.push("open"),
      }),
    }),
  );

  const row = button(container, "Review the release2h");
  expect(container.querySelector("output")).toBeNull();
  act(() => row.focus());
  expect(container.querySelector("output")?.textContent).toBe("Review the release");
  press(row);
  expect(heard).toEqual(["open"]);
});

test("a row that opens nothing still hangs the app's hint, raised as the keyboard reaches its words", () => {
  const container = draw(
    createElement(List, {
      label: "Goal",
      children: createElement(ListRow, {
        title: "Every invitation test passes",
        hint: { Hint: SayingHint, label: "Every invitation test passes" },
      }),
    }),
  );

  expect(container.querySelector("button")).toBeNull();
  const words = container.querySelector<HTMLElement>("[tabindex='0']");
  expect(words).not.toBeNull();
  act(() => words?.focus());
  expect(container.querySelector("output")?.textContent).toBe("Every invitation test passes");
});

test("a row that keeps focus, pressed with the pointer, leaves the focus on the field and is pressed", () => {
  const pressed: string[] = [];

  const container = draw(
    createElement(
      "div",
      null,
      createElement("input", { "aria-label": "Search tools" }),
      createElement(List, {
        label: "Tools",
        children: [
          createElement(ListRow, {
            key: "keeps",
            title: "create_issue",
            keepFocus: true,
            onPress: () => pressed.push("create_issue"),
          }),
          createElement(ListRow, {
            key: "takes",
            title: "list_issues",
            onPress: () => pressed.push("list_issues"),
          }),
        ],
      }),
    ),
  );

  const field = container.querySelector("input");

  if (field === null) throw new Error("not drawn");
  act(() => field.focus());

  const pointerPress = (row: HTMLButtonElement) => {
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    act(() => {
      row.dispatchEvent(down);

      if (!down.defaultPrevented) row.focus();
      row.click();
    });
  };

  pointerPress(button(container, "create_issue"));
  expect(document.activeElement).toBe(field);
  pointerPress(button(container, "list_issues"));
  expect(document.activeElement).toBe(button(container, "list_issues"));
  expect(pressed).toEqual(["create_issue", "list_issues"]);
});

test("a row out of the tab order is skipped by Tab, yet takes the focus handed to it and its press", () => {
  const pressed: string[] = [];
  let handed: HTMLElement | null = null;

  const container = draw(
    createElement(List, {
      label: "Tools",
      children: createElement(ListRow, {
        title: "create_issue",
        tabbable: false,
        ref: (element: HTMLElement | null) => {
          handed = element;
        },
        onPress: () => pressed.push("create_issue"),
      }),
    }),
  );

  const row = button(container, "create_issue");
  expect(row.tabIndex).toBe(-1);
  act(() => handed?.focus());
  expect(document.activeElement).toBe(row);
  press(row);
  expect(pressed).toEqual(["create_issue"]);
});

test("an unavailable row refuses its press and takes no focus", () => {
  const pressed: string[] = [];

  const container = draw(
    createElement(List, {
      label: "Tasks",
      children: createElement(ListRow, {
        title: "Ship the release",
        disabled: true,
        onPress: () => pressed.push("open"),
      }),
    }),
  );

  const row = button(container, "Ship the release");
  press(row);
  act(() => row.focus());
  expect(pressed).toEqual([]);
  expect(document.activeElement).not.toBe(row);
});

test("a field driving the list names a row by its id, which finds that row's words", () => {
  const container = draw(
    createElement(
      "div",
      null,
      createElement("input", { "aria-label": "Search tools", "aria-activedescendant": "tool-1" }),
      createElement(List, {
        label: "Tools",
        children: [
          createElement(ListRow, { key: "0", id: "tool-0", title: "create_issue" }),
          createElement(ListRow, { key: "1", id: "tool-1", title: "list_issues" }),
        ],
      }),
    ),
  );

  const active = container.querySelector("input")?.getAttribute("aria-activedescendant");
  expect(document.getElementById(active ?? "")?.textContent).toBe("list_issues");
});

test("a row's chevron says nothing to a reader, so the row still reads as its words", () => {
  const container = draw(
    createElement(List, {
      label: "Tools",
      children: createElement(ListRow, {
        title: "create_issue",
        description: "Opens an issue",
        chevron: true,
        onPress: () => undefined,
      }),
    }),
  );

  const row = button(container, "create_issueOpens an issue");
  expect(row.querySelector("svg")?.closest('[aria-hidden="true"]')).not.toBeNull();
});

function standInResizeObserver(): () => void {
  const watching = new Set<(entries: readonly ResizeObserverEntry[]) => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly #callback: (entries: readonly ResizeObserverEntry[]) => void;
      constructor(callback: (entries: readonly ResizeObserverEntry[]) => void) {
        this.#callback = callback;
      }
      observe(): void {
        watching.add(this.#callback);
      }
      unobserve(): void {}
      disconnect(): void {
        watching.delete(this.#callback);
      }
    },
  );

  return () => {
    for (const callback of [...watching]) callback([]);
  };
}

test("acts shown only on hover are still met by Tab after their row, and pressed without it", () => {
  standInResizeObserver();
  const heard: string[] = [];

  const container = draw(
    createElement(List, {
      label: "Shells",
      children: createElement(ListRow, {
        title: "zsh",
        meta: "Running",
        actionsAt: LIST_ROW_ACTIONS.HOVER,
        onPress: () => heard.push("show"),
        actions: createElement(IconButton, {
          icon: glyph(),
          label: "End zsh",
          onClick: () => heard.push("end"),
        }),
      }),
    }),
  );

  const order = [button(container, "zshRunning"), button(container, "End zsh")];
  expect([...container.querySelectorAll("button")]).toEqual(order);
  press(button(container, "End zsh"));
  expect(heard).toEqual(["end"]);
});

test("an app hears whether a row's title is cut short, whenever its box resizes", () => {
  const heard: boolean[] = [];
  const resized = standInResizeObserver();
  let width = 120;
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
  draw(
    createElement(List, {
      label: "Pull requests",
      children: createElement(ListRow, {
        title: "Draw the sidebar's rows with the shared ListRow",
        onPress: () => undefined,
        onTitleClipped: (clipped: boolean) => heard.push(clipped),
      }),
    }),
  );
  act(() => resized());
  width = 320;
  act(() => resized());
  expect(heard).toEqual([false, true]);
});

test("a title whose own one-line fades its words is not also cut short by the row, so it fades once", () => {
  const heard: boolean[] = [];
  const resized = standInResizeObserver();
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("ui-one-line") ? 400 : 203;
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(200);
  const name = "Find why the rounding test flakes on the nightly run";

  const container = draw(
    createElement(List, {
      label: "Agents",
      children: createElement(ListRow, {
        title: createElement(OneLine, { words: name, children: name }),
        onPress: () => undefined,
        onTitleClipped: (clipped: boolean) => heard.push(clipped),
      }),
    }),
  );

  act(() => resized());
  expect(container.querySelector(".ui-one-line")?.getAttribute("data-overflow")).toBe("true");
  expect(heard).toEqual([false]);
});

test("a regular row's description says it is cut short once its words run past its box", () => {
  const resized = standInResizeObserver();
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(320);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);

  const container = draw(
    createElement(List, {
      label: "Inbox",
      children: createElement(ListRow, {
        title: "Run the memberships migration on preview",
        description: "The member who sent it / Any admin / Billing",
        onPress: () => undefined,
      }),
    }),
  );

  act(() => resized());
  const description = container.querySelector(".ui-list-row-description");
  expect(description?.getAttribute("data-overflow")).toBe("true");
});

test("a row a run draws stands where the run places it, at the top level and nested alike", () => {
  const keys = ["first", "nested", "last"];
  const scroller = createRef<HTMLDivElement>();

  const container = draw(
    createElement(
      "div",
      { ref: scroller },
      createElement(VirtualRows, {
        scroller,
        keys,
        estimate: 40,
        anchor: VIRTUAL_ROWS_ANCHOR.START,
        listItems: true,
        children: (index: number, place) =>
          createElement(ListRow, {
            title: keys[index] ?? "",
            depth: keys[index] === "nested" ? 1 : 0,
            onPress: ignore,
            place,
          }),
      }),
    ),
  );

  const rows = [...container.querySelectorAll<HTMLElement>("li[data-row-key]")];
  expect(rows.map((row) => row.dataset.rowKey)).toEqual(keys);
  expect(rows.map((row) => row.style.position)).toEqual(["absolute", "absolute", "absolute"]);
  expect(rows.map((row) => row.style.top)).toEqual(["0px", "40px", "80px"]);
});

test("a row its run's caller draws again with new words under the same key shows the new words", () => {
  const keys = ["message"];
  let write: (words: string) => void = () => {};

  function Streaming(): React.JSX.Element {
    const scroller = useRef<HTMLDivElement>(null);
    const [words, setWords] = useState("The agent is");
    write = setWords;

    return createElement(
      "div",
      { ref: scroller },
      createElement(VirtualRows, {
        scroller,
        keys,
        estimate: 40,
        listItems: true,
        children: (_index: number, place) =>
          createElement(ListRow, { title: words, onPress: ignore, place }),
      }),
    );
  }

  const container = draw(createElement(Streaming));
  expect(button(container, "The agent is")).toBeDefined();

  act(() => write("The agent is writing"));

  expect(button(container, "The agent is writing")).toBeDefined();
});

test("a row that ticks a box is read as a checkbox, checked as its owner holds it, and its press turns it", () => {
  function Ticks() {
    const [ticked, setTicked] = useState(false);

    return createElement(
      List,
      { label: "Follow-ups" },
      createElement(ListRow, {
        title: "Show pending invitations",
        checked: ticked,
        onPress: () => setTicked((was) => !was),
      }),
    );
  }

  const container = draw(createElement(Ticks));
  const row = button(container, "Show pending invitations");
  expect(row.getAttribute("role")).toBe("checkbox");
  expect(row.getAttribute("aria-checked")).toBe("false");
  press(row);
  expect(row.getAttribute("aria-checked")).toBe("true");
});

test("a row taken away with the pointer on its press is heard as the pointer leaving it, as a row left is", () => {
  const heard: boolean[] = [];
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  const list = (rows: readonly string[]) =>
    createElement(
      List,
      { label: "Members" },
      rows.map((name) =>
        createElement(ListRow, {
          key: name,
          title: name,
          onPress: ignore,
          onPoint: (over: boolean) => heard.push(over),
        }),
      ),
    );

  act(() => root.render(list(["ada", "grace"])));
  act(() => {
    button(container, "ada").dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
  });
  act(() => root.render(list(["grace"])));
  expect(heard).toEqual([true, false]);
  act(() => root.unmount());
});

interface TwoRuns {
  readonly container: HTMLElement;
  readonly drawn: (name: string) => (string | null)[];
  readonly view: { top: number; height: number; belowAt?: number };
  readonly redraw: () => void;
  readonly scroller: React.RefObject<HTMLDivElement | null>;
}

function drawTwoRuns(
  above: readonly string[],
  below: readonly string[],
  view: { top: number; height: number; belowAt?: number },
  runs?: React.RefObject<VirtualRuns | null>,
  belowEnds?: boolean[],
): TwoRuns {
  const scroller = createRef<HTMLDivElement>();
  vi.spyOn(HTMLElement.prototype, "scrollTop", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this === scroller.current ? view.top : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this === scroller.current ? view.height : 0;
  });
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this === scroller.current ? (above.length + below.length) * 40 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("run-below") ? (view.belowAt ?? above.length * 40) : 0;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return DOMRect.fromRect({ width: 400, height: this === scroller.current ? view.height : 0 });
  });

  const run = (
    keys: readonly string[],
    className: string,
    handle: React.RefObject<VirtualRowsHandle | null>,
    ends?: boolean[],
  ) =>
    createElement(VirtualRows, {
      scroller,
      keys,
      className,
      handle,
      onAtEnd: ends === undefined ? undefined : (at: boolean) => ends.push(at),
      estimate: 40,
      anchor: VIRTUAL_ROWS_ANCHOR.START,
      listItems: true,
      children: (index: number, place) =>
        createElement(ListRow, { title: keys[index] ?? "", onPress: ignore, place }),
    });

  const redrawn = { current: (): void => undefined };

  function Runs(): React.JSX.Element {
    const held = useVirtualRuns();
    const first = useRef<VirtualRowsHandle>(null);
    const second = useRef<VirtualRowsHandle>(null);
    const [, setDrawn] = useState(0);
    redrawn.current = () => setDrawn((count) => count + 1);

    if (runs !== undefined) runs.current = held;
    useEffect(() => {
      const left = [held.hold(first), held.hold(second)];

      return () => {
        for (const leave of left) leave();
      };
    }, [held]);

    return createElement(
      "div",
      { ref: scroller },
      run(above, "run-above", first),
      run(below, "run-below", second, belowEnds),
    );
  }

  const container = draw(createElement(Runs));

  const drawn = (name: string) =>
    [...container.querySelectorAll(`.${name} li`)].map((row) => row.textContent);

  return { container, drawn, view, scroller, redraw: () => redrawn.current() };
}

const nameRows = (name: string, count: number) =>
  Array.from({ length: count }, (_, at) => `${name} ${at}`);

test("a run left above the view in its first frame draws its rows once a later scroll brings its last row in, before the frame paints", () => {
  const { drawn, view, scroller } = drawTwoRuns(nameRows("above", 20), nameRows("below", 20), {
    top: 900,
    height: 400,
  });

  expect(drawn("run-above")).toEqual([]);

  for (const top of [850, 780]) {
    view.top = top;
    act(() => scroller.current?.dispatchEvent(new Event("scroll")));
  }

  expect(drawn("run-above")).toContain("above 19");
});

test("a run left below the view in its first frame draws every row the view grows over, with no scroll", () => {
  const resized = standInResizeObserver();

  const { drawn, view } = drawTwoRuns(nameRows("above", 20), nameRows("below", 20), {
    top: 0,
    height: 400,
  });

  expect(drawn("run-below")).toEqual([]);

  view.height = 1000;
  let inFrame: (string | null)[] = [];
  act(() => {
    resized();
    inFrame = drawn("run-below");
  });

  expect(inFrame).toEqual(nameRows("below", 5));
});

test("a run left below the view in its first frame draws its row in the next frame once a redraw above moves it into view, before the frame paints", () => {
  const frames = new Map<number, FrameRequestCallback>();
  let asked = 0;

  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    asked += 1;
    frames.set(asked, frame);

    return asked;
  });
  vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => frames.delete(id));

  const { drawn, view, redraw } = drawTwoRuns(nameRows("above", 20), ["below 0"], {
    top: 0,
    height: 400,
  });

  expect(drawn("run-below")).toEqual([]);

  view.belowAt = 200;
  act(() => redraw());
  act(() => {
    const due = [...frames.values()];
    frames.clear();

    for (const frame of due) frame(0);
  });

  expect(drawn("run-below")).toEqual(["below 0"]);
});

test("a run left below the view in its first frame says it is at its end once the view grows over its end, with no scroll", () => {
  const resized = standInResizeObserver();
  const ends: boolean[] = [];

  const { drawn, view } = drawTwoRuns(
    nameRows("above", 20),
    nameRows("below", 5),
    { top: 0, height: 400 },
    undefined,
    ends,
  );

  expect(drawn("run-below")).toEqual([]);

  view.height = 1100;
  act(() => resized());

  expect(ends.at(-1)).toBe(true);
});

test("a list's keys hold every run in order, a run left undrawn in its first frame among them", () => {
  const runs = createRef<VirtualRuns>();
  const above = nameRows("above", 20);
  const below = nameRows("below", 20);
  drawTwoRuns(above, below, { top: 900, height: 400 }, runs);

  expect(runs.current?.keys()).toEqual([...above, ...below]);
});
