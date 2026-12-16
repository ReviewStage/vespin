// @vitest-environment jsdom

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import {
  DROP_PAYLOAD,
  type DropPayload,
  type Dropped,
  useDropTarget,
  useStrayDropGuard,
} from "./use-drop-target.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

interface Carried {
  readonly files?: readonly File[];
  readonly data?: Readonly<Record<string, string>>;
}

interface FakeTransfer {
  readonly types: readonly string[];
  readonly files: readonly File[];
  dropEffect: string;
  readonly getData: (type: string) => string;
}

function transferOf({ files = [], data = {} }: Carried): FakeTransfer {
  const types = [...(files.length > 0 ? ["Files"] : []), ...Object.keys(data)];

  return {
    types,
    files,
    dropEffect: "none",
    getData: (type: string) => data[type] ?? "",
  };
}

function fire(
  on: Element,
  type: "dragover" | "dragleave" | "drop",
  carried: Carried,
  relatedTarget: EventTarget | null = null,
): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: transferOf(carried) });
  Object.defineProperty(event, "relatedTarget", { value: relatedTarget });
  act(() => {
    on.dispatchEvent(event);
  });

  return event;
}

interface Pane {
  readonly name: string;
  readonly takes?: readonly DropPayload[];
  readonly open?: boolean;
  readonly children?: ReactNode;
}

function makePane(took: Map<string, Dropped>) {
  return function DropPane({ name, takes, open, children }: Pane): React.JSX.Element {
    const drop = useDropTarget((dropped) => took.set(name, dropped), { takes, open });

    return createElement(
      "div",
      { "data-pane": name, "data-over": drop.over ? "true" : "false", ...drop.target },
      children,
    );
  };
}

function mount(node: ReactNode): HTMLElement {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(node));

  return host;
}

function pane(host: HTMLElement, name: string): HTMLElement {
  const found = host.querySelector<HTMLElement>(`[data-pane="${name}"]`);

  if (found === null) throw new Error(`no pane ${name}`);

  return found;
}

const PICTURE = { files: [new File(["x"], "shot.png", { type: "image/png" })] };

const LINK = {
  data: { "text/uri-list": "# a comment\nhttps://example.com/a", "text/plain": "Example" },
};

test("a pane lights while files hover it, takes them on drop, and goes dark", () => {
  const took = new Map<string, Dropped>();
  const DropPane = makePane(took);
  const host = mount(createElement(DropPane, { name: "chat" }));
  const chat = pane(host, "chat");

  const over = fire(chat, "dragover", PICTURE);

  expect(over.defaultPrevented).toBe(true);
  expect(chat.dataset["over"]).toBe("true");

  fire(chat, "drop", PICTURE);

  expect(chat.dataset["over"]).toBe("false");
  expect(took.get("chat")).toEqual({ kind: DROP_PAYLOAD.FILES, files: PICTURE.files });
});

test("moving onto a child keeps the pane lit, and leaving it or the window darkens it", () => {
  const DropPane = makePane(new Map());
  const host = mount(createElement(DropPane, { name: "chat" }, createElement("p")));
  const chat = pane(host, "chat");
  const child = chat.querySelector("p");

  if (child === null) throw new Error("no child");
  fire(chat, "dragover", PICTURE);
  fire(chat, "dragleave", PICTURE, child);

  expect(chat.dataset["over"]).toBe("true");

  fire(chat, "dragleave", PICTURE, document.body);

  expect(chat.dataset["over"]).toBe("false");

  fire(chat, "dragover", PICTURE);
  fire(chat, "dragleave", PICTURE, null);

  expect(chat.dataset["over"]).toBe("false");
});

test("the innermost pane that takes the drag claims it, and the one around it stays dark", () => {
  const took = new Map<string, Dropped>();
  const DropPane = makePane(took);

  const host = mount(
    createElement(DropPane, { name: "inbox" }, createElement(DropPane, { name: "card" })),
  );

  const inbox = pane(host, "inbox");
  const card = pane(host, "card");

  fire(inbox, "dragover", PICTURE);
  fire(card, "dragover", PICTURE);

  expect(card.dataset["over"]).toBe("true");
  expect(inbox.dataset["over"]).toBe("false");

  fire(card, "drop", PICTURE);

  expect([...took.keys()]).toEqual(["card"]);
});

test("a link is taken before its text, and a pane that takes only files lets it pass", () => {
  const took = new Map<string, Dropped>();
  const DropPane = makePane(took);

  const host = mount(
    createElement(
      "div",
      null,
      createElement(DropPane, {
        name: "row",
        takes: [DROP_PAYLOAD.FILES, DROP_PAYLOAD.LINK, DROP_PAYLOAD.TEXT],
      }),
      createElement(DropPane, { name: "files" }),
    ),
  );

  const passed = fire(pane(host, "files"), "dragover", LINK);

  expect(passed.defaultPrevented).toBe(false);
  expect(pane(host, "files").dataset["over"]).toBe("false");

  fire(pane(host, "row"), "dragover", LINK);
  fire(pane(host, "row"), "drop", LINK);

  expect(took.get("row")).toEqual({
    kind: DROP_PAYLOAD.LINK,
    link: "https://example.com/a",
    text: "Example",
  });
});

test("a closed pane neither lights nor takes a drop", () => {
  const took = new Map<string, Dropped>();
  const DropPane = makePane(took);
  const host = mount(createElement(DropPane, { name: "ended", open: false }));
  const ended = pane(host, "ended");

  const over = fire(ended, "dragover", PICTURE);
  fire(ended, "drop", PICTURE);

  expect(over.defaultPrevented).toBe(false);
  expect(ended.dataset["over"]).toBe("false");
  expect(took.size).toBe(0);
});

test("a file let go outside every pane is refused rather than opened, and text passes", () => {
  function Guarded(): null {
    useStrayDropGuard();

    return null;
  }

  mount(createElement(Guarded));
  const stray = document.body.appendChild(document.createElement("section"));

  expect(fire(stray, "dragover", PICTURE).defaultPrevented).toBe(true);
  expect(fire(stray, "drop", PICTURE).defaultPrevented).toBe(true);
  expect(fire(stray, "dragover", { data: { "text/plain": "words" } }).defaultPrevented).toBe(false);
});

test("text an editable inside the pane already took is not taken twice, but files still are", () => {
  const took = new Map<string, Dropped>();
  const DropPane = makePane(took);

  const host = mount(
    createElement(DropPane, {
      name: "chat",
      takes: [DROP_PAYLOAD.FILES, DROP_PAYLOAD.TEXT],
      children: createElement("p", { "data-editor": "" }),
    }),
  );

  const editor = host.querySelector("[data-editor]");

  if (editor === null) throw new Error("no editor");
  editor.addEventListener("drop", (event) => event.preventDefault());

  fire(editor, "drop", { data: { "text/plain": "inserted where it fell" } });

  expect(took.size).toBe(0);

  fire(editor, "drop", PICTURE);

  expect(took.get("chat")).toEqual({ kind: DROP_PAYLOAD.FILES, files: PICTURE.files });
});
