// @vitest-environment jsdom

import { Activity, act, createElement, Profiler, type ReactNode, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { PaneDropScope, PaneHandedDrops, usePaneDrop, useTakesPaneDrops } from "./drop-pane.js";
import { type HandedDrop, handDrop } from "./handed-drops.js";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function dropFile(on: Element, file: File): void {
  for (const type of ["dragover", "drop"]) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", {
      value: { types: ["Files"], files: [file], dropEffect: "none", getData: () => "" },
    });
    act(() => {
      on.dispatchEvent(event);
    });
  }
}

function Pane({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const pane = usePaneDrop();

  return createElement(
    "section",
    { "data-pane": "", ...pane.target },
    createElement(PaneDropScope, { pane, children }),
  );
}

function Taker({ take }: { readonly take: (drop: HandedDrop) => boolean }): null {
  useTakesPaneDrops(take, true);

  return null;
}

function takerNamed(name: string, took: string[]) {
  return (drop: HandedDrop) => {
    took.push(`${name}:${drop.files.map((file) => file.name).join()}`);

    return true;
  };
}

test("a pane still hands drops to its composer after a second taker inside it leaves", () => {
  const took: string[] = [];
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  const dock = takerNamed("dock", took);
  const editor = takerNamed("editor", took);

  const draw = (editing: boolean) =>
    act(() =>
      root.render(
        createElement(
          Pane,
          null,
          createElement(Taker, { take: dock }),
          editing ? createElement(Taker, { take: editor }) : null,
        ),
      ),
    );

  draw(true);
  draw(false);
  const section = host.querySelector("[data-pane]");

  if (section === null) throw new Error("no pane");

  dropFile(section, new File(["x"], "shot.png", { type: "image/png" }));

  expect(took).toEqual(["dock:shot.png"]);
});

test("a kept pane shown again draws nothing anew, and still hands drops to its composer", () => {
  const took: string[] = [];
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  let draws = 0;

  const pane = createElement(
    Profiler,
    { id: "pane", onRender: () => (draws += 1) },
    createElement(Pane, null, createElement(Taker, { take: takerNamed("composer", took) })),
  );

  const show = (mode: "visible" | "hidden") =>
    act(() => root.render(createElement(Activity, { mode, children: pane })));

  show("visible");
  draws = 0;
  show("hidden");
  show("visible");
  expect(draws).toBe(0);

  const section = host.querySelector("[data-pane]");

  if (section === null) throw new Error("no pane");

  dropFile(section, new File(["x"], "shot.png", { type: "image/png" }));

  expect(took).toEqual(["composer:shot.png"]);
});

function HandedPane({ to, children }: { readonly to: string; readonly children: ReactNode }) {
  const pane = usePaneDrop();
  const reach = useRef<HTMLDivElement>(null);

  return createElement(
    "div",
    { ref: reach },
    createElement(PaneHandedDrops, { to, pane, reach }),
    createElement(PaneDropScope, { pane, children }),
  );
}

test("a drop handed to a hidden pane reaches its composer once the pane is shown again", () => {
  const took: string[] = [];
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  const composer = createElement(Taker, { take: takerNamed("composer", took) });
  const pane = createElement(HandedPane, { to: "card", children: composer });

  const show = (mode: "visible" | "hidden") =>
    act(() => root.render(createElement(Activity, { mode, children: pane })));

  show("visible");
  show("hidden");
  act(() => void handDrop("card", { files: [new File(["x"], "shot.png")], words: undefined }));
  expect(took).toEqual([]);

  show("visible");
  expect(took).toEqual(["composer:shot.png"]);
});
