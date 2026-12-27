// @vitest-environment jsdom

import { taskListFollowing } from "@repo/host/task-list-following";
import { MenuNoteRow } from "@repo/ui";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { AppAsk } from "./app-ask.js";
import { CommandAsk } from "./command-ask.js";
import { TaskListCollectionsProvider } from "./task-list-collections.js";
import { fakeAppPlatform, QUIET_PANEL } from "./testing/app-platform.js";

const ASK = {
  open: true,
  onAllowOnce: () => undefined,
  onAllowAlways: () => undefined,
  onDeny: () => undefined,
  expiresAt: Date.parse("2100-01-01T00:00:00Z"),
  noteMaxLength: 100,
  machine: { id: "3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b", name: "Ada's Mac" },
};

let root: Root | undefined;

beforeEach(() => {
  fakeAppPlatform(QUIET_PANEL);
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

function draw(drawn: ReactElement): void {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root?.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(TaskListCollectionsProvider, {
          collections: taskListFollowing().collections,
          children: drawn,
        }),
      ),
    ),
  );
}

function recorded(drawn: ReactElement): string {
  draw(drawn);
  expect(document.body.textContent).toContain("Ada");

  for (const masked of document.querySelectorAll(`.${REPLAY_PRIVATE}`)) masked.remove();

  return document.body.textContent;
}

test("an ask to run a command masks the machine's name in session replay", () => {
  const words = recorded(
    createElement(CommandAsk, { ...ASK, command: "ls", copy: () => Promise.resolve() }),
  );

  expect(words).toContain("Just this once");
  expect(words).not.toContain("Ada");
});

test("an ask to use an app masks the machine's name in session replay", () => {
  const words = recorded(createElement(AppAsk, { ...ASK, app: { name: "Notes" } }));

  expect(words).toContain("Let agents use Notes?");
  expect(words).not.toContain("Ada");
});

test.each([
  ["a command", createElement(CommandAsk, { ...ASK, command: "ls", copy: async () => undefined })],
  ["an app", createElement(AppAsk, { ...ASK, app: { name: "Notes" } })],
])("an ask for %s names its machine with a chip that leads nowhere", (_, ask) => {
  draw(ask);
  const chip = document.querySelector('[data-kind="machine"]');

  expect(chip?.querySelector(".ui-inline-ref-label")?.textContent).toBe("Ada's Mac");
  expect(chip?.matches("button, a, [role='button'], [role='link']")).toBe(false);
});

test("a menu's note masks the people it names in session replay", () => {
  const words = recorded(
    createElement(MenuNoteRow, {
      glyph: null,
      label: "GitHub",
      end: { words: "Ask Ada to connect GitHub" },
    }),
  );

  expect(words).toBe("GitHub");
});
