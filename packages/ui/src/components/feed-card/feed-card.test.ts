// @vitest-environment jsdom

import { TASK_STATUS } from "@repo/features/task-wire";
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { DisclosureFind } from "../disclosure/disclosure.js";
import { useKeptShown, whileKeptShown } from "../kept-pane/kept-pane.js";
import { FeedCard } from "./feed-card.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const SETTLED = "Answered";
const THREAD = "Cut the release tonight.";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function HandledCard(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(0);

  return createElement(
    "div",
    null,
    createElement(FeedCard, {
      place: "Release manager",
      onOpenPlace: () => setOpened((count) => count + 1),
      standing: { status: TASK_STATUS.DONE, label: SETTLED, settled: SETTLED },
      fold: { open, onToggle: () => setOpen((was) => !was) },
      children: THREAD,
    }),
    createElement("output", null, `place opened ${opened}`),
  );
}

function draw(): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(HandledCard)));

  return container;
}

function press(target: Element | null | undefined): void {
  if (!(target instanceof HTMLElement)) throw new Error("Nothing to press");
  act(() => target.click());
}

function byText(within: HTMLElement, words: string): HTMLElement | undefined {
  return [...within.querySelectorAll<HTMLElement>("*")].find(
    (each) => each.children.length === 0 && each.textContent === words,
  );
}

function shown(within: HTMLElement, words: string): boolean {
  const found = byText(within, words);

  return found !== undefined && found.closest("[hidden]") === null;
}

test("a press on a folded card's head toggles its fold, and the place in it keeps its own press", () => {
  const card = draw();

  press(byText(card, SETTLED));
  expect(shown(card, THREAD)).toBe(true);

  press(byText(card, SETTLED));
  expect(shown(card, THREAD)).toBe(false);

  press(byText(card, "Release manager")?.closest("button"));
  expect(shown(card, THREAD)).toBe(false);
  expect(card.textContent).toContain("place opened 1");
});

test("a press on a pressable card's bare ground runs onPress without catching nested controls", () => {
  let pressed = 0;
  let openedPlace = 0;
  let nested = 0;

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      createElement(FeedCard, {
        place: "Release manager",
        title: "Reply",
        onOpenPlace: () => {
          openedPlace += 1;
        },
        onPress: () => {
          pressed += 1;
        },
        children: createElement(
          "div",
          null,
          createElement("span", null, "Make a new agent"),
          createElement(
            "button",
            {
              type: "button",
              onClick: () => {
                nested += 1;
              },
            },
            "Send",
          ),
        ),
      }),
    ),
  );

  press(byText(container, "Make a new agent"));
  expect(pressed).toBe(1);

  press(byText(container, "Reply"));
  expect(pressed).toBe(2);

  press(byText(container, "Release manager")?.closest("button"));
  expect(openedPlace).toBe(1);
  expect(pressed).toBe(2);

  press(byText(container, "Send"));
  expect(nested).toBe(1);
  expect(pressed).toBe(2);
});

function AttachingReply({ reading }: { reading: Promise<string> }): React.JSX.Element {
  const [attached, setAttached] = useState<string | undefined>();

  useEffect(() => {
    let mounted = true;
    void reading.then((name) => {
      if (mounted) setAttached(name);
    });

    return () => {
      mounted = false;
    };
  }, [reading]);

  return createElement("span", null, attached === undefined ? "Reading" : `Attached ${attached}`);
}

function OpenCard({ reading }: { reading: Promise<string> }): React.JSX.Element {
  const [open, setOpen] = useState(true);

  return createElement(FeedCard, {
    place: "Release manager",
    title: "Cut the release?",
    fold: { open, onToggle: () => setOpen((was) => !was) },
    children: createElement(AttachingReply, { reading }),
  });
}

test("a card folded while its reply is still attaching a file shows the file once unfolded", async () => {
  const { promise: reading, resolve } = Promise.withResolvers<string>();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(OpenCard, { reading })));

  expect(shown(container, "Reading")).toBe(true);

  press(byText(container, "Cut the release?"));
  expect(shown(container, "Reading")).toBe(false);

  await act(async () => resolve("logo.png"));

  press(byText(container, "Cut the release?"));
  expect(shown(container, "Attached logo.png")).toBe(true);
});

function Dictating({ stopped }: { stopped: string[] }): React.JSX.Element {
  const shown = useKeptShown();

  useEffect(() => whileKeptShown(shown, () => () => stopped.push("stopped")), [shown, stopped]);

  return createElement("span", null, "Recording");
}

function DictatingCard({ stopped }: { stopped: string[] }): React.JSX.Element {
  const [open, setOpen] = useState(true);

  return createElement(FeedCard, {
    place: "Release manager",
    title: "Cut the release?",
    fold: { open, onToggle: () => setOpen((was) => !was) },
    children: createElement(Dictating, { stopped }),
  });
}

test("folding a card tells its reply it is no longer shown, so a recording stops", () => {
  const stopped: string[] = [];
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(DictatingCard, { stopped })));

  expect(stopped).toEqual([]);

  press(byText(container, "Cut the release?"));
  expect(shown(container, "Recording")).toBe(false);
  expect(stopped).toEqual(["stopped"]);
});

function FoldedCard({ finding }: { finding: boolean }): React.JSX.Element {
  const [open, setOpen] = useState(false);

  return createElement(DisclosureFind, {
    finding,
    children: createElement(FeedCard, {
      place: "Release manager",
      title: "Cut the release?",
      fold: { open, onToggle: () => setOpen((was) => !was) },
      children: THREAD,
    }),
  });
}

test("a folded card Find drew without revealing lets its body go once Find closes", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(FoldedCard, { finding: false })));
  expect(byText(container, THREAD)).toBeUndefined();

  act(() => root.render(createElement(FoldedCard, { finding: true })));
  expect(byText(container, THREAD)).toBeDefined();

  act(() => root.render(createElement(FoldedCard, { finding: false })));
  expect(byText(container, THREAD)).toBeUndefined();
});

test("a folded card takes no drop until it is opened", () => {
  const dropped: string[] = [];

  const drop = {
    target: {
      onDragOver: () => undefined,
      onDragLeave: () => undefined,
      onDrop: () => dropped.push("taken"),
    },
    overlay: createElement("span", null, "Drop to upload"),
  };

  function DropCard({ open }: { readonly open: boolean }): React.JSX.Element {
    return createElement(FeedCard, {
      place: "Release manager",
      fold: { open, onToggle: () => undefined },
      drop,
      children: THREAD,
    });
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  const dropOnHead = () => {
    const head = container.querySelector(".ui-feed-card-head");

    if (head === null) throw new Error("no card head");
    act(() => {
      head.dispatchEvent(new Event("drop", { bubbles: true, cancelable: true }));
    });
  };

  act(() => root.render(createElement(DropCard, { open: false })));
  dropOnHead();

  expect(dropped).toEqual([]);
  expect(container.textContent).not.toContain("Drop to upload");

  act(() => root.render(createElement(DropCard, { open: true })));
  dropOnHead();

  expect(dropped).toEqual(["taken"]);
});
