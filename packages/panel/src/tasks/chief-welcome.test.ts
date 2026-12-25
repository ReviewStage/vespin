// @vitest-environment jsdom

import { ProgressTracker } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { ShellRoomContext } from "../stage-room.js";
import { type ChiefStart, ChiefStartCard } from "./chief-welcome.js";
import { CHIEF_START, CHIEF_START_SHOWN, chiefAsks } from "./chief-welcome-model.js";

const REPOSITORIES = ["ada/relay", "ada/ledger"];

const START: ChiefStart = {
  shown: CHIEF_START_SHOWN.ASKS,
  written: false,
  unpaid: undefined,
  models: [],
  mend: undefined,
  repositoryLeft: false,
  repositories: REPOSITORIES,
};

afterEach(() => {
  document.body.innerHTML = "";
});

function askWords(room: ShellRoom): string {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root.render(
      createElement(
        ShellRoomContext.Provider,
        { value: room },
        createElement(ChiefStartCard, { agentId: "chief", taskId: null, start: START }),
      ),
    ),
  );
  const words = document.body.textContent ?? "";
  act(() => root.unmount());

  return words;
}

test("on a phone the Chief of Staff's asks show their whole title and drop the description, while a wide room keeps both", () => {
  const asks = chiefAsks(REPOSITORIES);
  const phone = askWords(SHELL_ROOM.NARROW);
  const wide = askWords(SHELL_ROOM.WIDE);

  for (const ask of asks) {
    expect(phone).toContain(ask.words);
    expect(phone).not.toContain(ask.what);
    expect(wide).toContain(ask.words);
    expect(wide).toContain(ask.what);
  }
});

test("a setup step that finishes counts, keeps the focused row, and takes no further press", () => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const setup = { ...START, shown: CHIEF_START_SHOWN.CHECKLIST };

  const draw = (start: ChiefStart) =>
    act(() =>
      root.render(createElement(ChiefStartCard, { agentId: "chief", taskId: null, start })),
    );

  const row = () =>
    [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes(CHIEF_START.FIRST_TASK),
    );

  const counted = () =>
    container.querySelector('[role="progressbar"]')?.getAttribute("aria-valuetext");

  draw(setup);
  expect(counted()).toBe("2 of 3 done");
  expect(row()?.getAttribute("aria-disabled")).toBe("false");
  row()?.focus();

  draw({ ...setup, written: true });
  expect(counted()).toBe("3 of 3 done");
  expect(row()?.textContent).toBe(`Done: ${CHIEF_START.FIRST_TASK}`);
  expect(row()?.getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(row());
  act(() => root.unmount());
});

test("a setup step's button is described by its help line until the step is done", () => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);

  const described = (done: boolean) => {
    const steps = [{ id: "github", label: "Connect GitHub", detail: "Ask Ada.", done }];
    act(() => root.render(createElement(ProgressTracker, { title: "Get set up", steps })));
    const id = container.querySelector("button")?.getAttribute("aria-describedby");

    return id && document.getElementById(id)?.textContent;
  };

  expect(described(false)).toBe("Ask Ada.");
  expect(described(true)).toBeNull();
  act(() => root.unmount());
});
