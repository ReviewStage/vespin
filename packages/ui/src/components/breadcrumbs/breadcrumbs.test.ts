// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { Breadcrumbs, type Crumb } from "./breadcrumbs.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function drawPath(crumbs: readonly Crumb[]): HTMLElement {
  const room = document.createElement("div");
  document.body.append(room);
  const root = createRoot(room);
  roots.push(root);
  act(() => root.render(createElement(Breadcrumbs, { label: "Path", crumbs })));

  return room;
}

function pressed(element: Element | null | undefined): void {
  if (!(element instanceof HTMLElement)) throw new Error("the control was not drawn");
  act(() => element.click());
}

function menuItems(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

test("a path past its most crumbs folds its middle into a menu that opens each one", () => {
  const onPress = vi.fn();
  const names = ["acme/relay", "src", "src", "db", "invites", "accept.ts"];

  const room = drawPath(
    names.map((label, at) => ({
      label,
      labelReplayMasked: true,
      onPress: at === names.length - 1 ? undefined : () => onPress(at),
    })),
  );

  const words = [...room.querySelectorAll(".ui-bcr__label")].map((each) => each.textContent);
  expect(words).toEqual(["acme/relay", "db", "invites", "accept.ts"]);
  expect(room.querySelector('[aria-current="page"]')?.textContent).toBe("accept.ts");

  const trigger = room.querySelector<HTMLElement>('[aria-haspopup="menu"]');
  pressed(trigger);
  expect(trigger?.getAttribute("aria-expanded")).toBe("true");
  expect(menuItems().map((item) => item.textContent)).toEqual(["src", "src"]);
  expect(menuItems().every((item) => item.querySelector(".ph-mask") !== null)).toBe(true);

  pressed(menuItems()[1]);
  expect(onPress).toHaveBeenCalledExactlyOnceWith(2);
  expect(menuItems()).toEqual([]);
  expect(document.activeElement).toBe(trigger);
});

test("a folded crumb whose own popup stands is closed by the trigger, not covered by the menu", () => {
  const onPress = vi.fn();

  const room = drawPath(
    ["acme/relay", "src", "db", "invites", "accept.ts"].map((label, at) => ({
      label,
      popup: "dialog",
      expanded: at === 1,
      onPress: () => onPress(at),
    })),
  );

  const trigger = room.querySelector('[aria-expanded="true"]');
  expect(trigger?.getAttribute("aria-haspopup")).toBe("dialog");
  pressed(trigger);
  expect(onPress).toHaveBeenCalledExactlyOnceWith(1);
  expect(menuItems()).toEqual([]);
});

test("the folded crumbs walk by arrow, wrap, and hand the focus back on Escape", () => {
  const drawn = document.createElement("style");
  drawn.textContent = ".ui-bcr__menu { display: grid !important; }";
  document.body.append(drawn);

  const room = drawPath(
    ["acme/relay", "src", "db", "invites", "links", "accept.ts"].map((label) => ({
      label,
      onPress: () => undefined,
    })),
  );

  const press = (key: string) =>
    act(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    });

  const trigger = room.querySelector<HTMLElement>('[aria-haspopup="menu"]');
  act(() => trigger?.focus());
  press("ArrowDown");
  expect(document.activeElement?.textContent).toBe("src");
  press("ArrowUp");
  expect(document.activeElement?.textContent).toBe("db");
  press("ArrowDown");
  expect(document.activeElement?.textContent).toBe("src");
  press("Escape");
  expect(menuItems()).toEqual([]);
  expect(document.activeElement).toBe(trigger);
});
