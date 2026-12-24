// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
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

function draw(count: number, reacted: boolean, onPress: () => void): React.JSX.Element {
  return createElement(ReactionChip, {
    emoji: "👍",
    count,
    label: `${count} reacted with thumbs up`,
    reacted,
    onPress,
  });
}

test("a reaction reports its press and shows the count it is given, short from a thousand up", () => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  const onPress = vi.fn<() => void>();

  act(() => root.render(draw(999, false, onPress)));
  const button = container.querySelector("button");
  expect(container.textContent).toBe("👍999");
  expect(button?.getAttribute("aria-pressed")).toBe("false");

  act(() => button?.click());
  expect(onPress).toHaveBeenCalledOnce();
  expect(container.textContent).toBe("👍999");

  act(() => root.render(draw(1236, true, onPress)));
  expect(container.textContent).toBe("👍1.2K");
  expect(button?.getAttribute("aria-pressed")).toBe("true");
  expect(button?.getAttribute("aria-label")).toBe("1236 reacted with thumbs up");
});
