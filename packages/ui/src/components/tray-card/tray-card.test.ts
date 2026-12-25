// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { TrayCard, TrayCardContent, TrayCardFooter, TrayCardHeader } from "./tray-card.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

test("interactive card marks data-interactive and data-selected, and a footer button presses alone", () => {
  const opened = vi.fn();
  const stopped = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  act(() =>
    root.render(
      createElement(
        TrayCard,
        { interactive: true, selected: true },
        createElement(TrayCardHeader, {
          title: createElement("button", { type: "button", onClick: opened }, "Support triage"),
        }),
        createElement(TrayCardContent, null, "142 tickets this week"),
        createElement(
          TrayCardFooter,
          null,
          createElement("button", { type: "button", onClick: stopped }, "Stop"),
        ),
      ),
    ),
  );

  const card = host.firstElementChild;
  expect(card?.hasAttribute("data-interactive")).toBe(true);
  expect(card?.hasAttribute("data-selected")).toBe(true);

  const buttons = [...host.querySelectorAll("button")];
  expect(buttons.map((button) => button.textContent)).toEqual(["Support triage", "Stop"]);

  act(() => buttons[1]?.click());

  expect(stopped).toHaveBeenCalledOnce();
  expect(opened).not.toHaveBeenCalled();
});
