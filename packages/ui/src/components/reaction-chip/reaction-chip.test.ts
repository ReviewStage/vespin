// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { ReactionChip } from "./reaction-chip.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function chip(count: number, reacted: boolean): React.JSX.Element {
  return createElement(ReactionChip, {
    emoji: "👍",
    count,
    label: `${count} reacted with thumbs up`,
    reacted,
    onPress: () => undefined,
  });
}

test("a reaction chip rolls its count and pops its emoji on the reader's own press alone", () => {
  const container = document.body.appendChild(document.createElement("ul"));
  const root = createRoot(container);
  roots.push(root);
  const popped = () => container.querySelector("[data-pop]")?.textContent;

  act(() => root.render(chip(1234, false)));
  expect(container.textContent).toBe("👍1,234");
  expect(container.querySelector(".ui-rolling-number")).not.toBeNull();
  expect(popped()).toBeUndefined();

  act(() => root.render(chip(1235, false)));
  expect(container.textContent).toBe("👍1,235");
  expect(popped()).toBeUndefined();

  act(() => root.render(chip(1236, true)));
  expect(container.textContent).toBe("👍1,236");
  expect(popped()).toBe("👍");
  expect(container.querySelector("button")?.getAttribute("aria-label")).toBe(
    "1236 reacted with thumbs up",
  );
});
