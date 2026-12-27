// @vitest-environment jsdom

import { TASK_STATUS } from "@repo/features/task-wire";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { TaskTopbar } from "./main-tabs.js";

const TASK = {
  id: "3f2e1d0c-9b8a-4c7d-8e6f-5a4b3c2d1e0f",
  name: "Fix the login",
  status: TASK_STATUS.IN_PROGRESS,
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function topbar() {
  writeAppState(stateWith({}, {}));
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  const draw = (props: Partial<ComponentProps<typeof TaskTopbar>>) =>
    act(() =>
      root.render(
        withQueryClient(
          createElement(TaskTopbar, {
            task: TASK,
            details: undefined,
            descriptionMenu: undefined,
            shown: true,
            ...props,
          }),
        ),
      ),
    );

  return { container, draw };
}

function elementSaying(container: HTMLElement, words: string): Element | undefined {
  return [...container.querySelectorAll("*")].find(
    (element) => element.childElementCount === 0 && element.textContent === words,
  );
}

test("a task's name in the bar toggles its details, opens its menu, and stays out of replays", async () => {
  const onToggle = vi.fn();
  const descriptionMenu = { groups: () => [[{ label: "Rename", onSelect: () => undefined }]] };
  const { container, draw } = topbar();
  draw({ details: { shown: false, onToggle }, descriptionMenu });

  const title = () => container.querySelector<HTMLButtonElement>("h1 button");
  expect(title()?.textContent).toBe(TASK.name);
  expect(title()?.getAttribute("aria-expanded")).toBe("false");
  const words = elementSaying(container, TASK.name);
  expect(words).toBeDefined();
  expect(words?.closest(`.${REPLAY_PRIVATE}`)).not.toBeNull();

  act(() => title()?.click());
  expect(onToggle).toHaveBeenCalledOnce();
  draw({ details: { shown: true, onToggle }, descriptionMenu });
  expect(title()?.getAttribute("aria-expanded")).toBe("true");

  await act(async () => {
    title()?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  expect(document.querySelector('[role="menu"]')?.textContent).toContain("Rename");
});
