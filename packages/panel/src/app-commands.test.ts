// @vitest-environment jsdom

import { APP_COMMAND } from "@repo/settings/shortcuts";
import { KeptPane } from "@repo/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { runAppCommand, useAppCommand, useAppKeymap } from "./app-commands.js";

const PAGES = ["task-seats", "task-invites"] as const;

type PageId = (typeof PAGES)[number];

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function Page({ id, ran }: { id: PageId; ran: PageId[] }): null {
  useAppCommand(APP_COMMAND.FIND, () => ran.push(id));

  return null;
}

function drawPages(shown: PageId, ran: PageId[], answering = true): void {
  const pages = PAGES.map((id) =>
    createElement(KeptPane, {
      key: id,
      shown: id === shown,
      answering,
      children: createElement(Page, { id, ran }),
    }),
  );

  act(() => root?.render(pages));
}

test("a command runs on the kept page on screen once it answers, never on a page kept hidden beside it", () => {
  root = createRoot(document.createElement("div"));
  const ran: PageId[] = [];

  drawPages("task-seats", ran);
  runAppCommand(APP_COMMAND.FIND);
  drawPages("task-invites", ran);
  runAppCommand(APP_COMMAND.FIND);
  drawPages("task-seats", ran);
  runAppCommand(APP_COMMAND.FIND);
  drawPages("task-invites", ran, false);
  runAppCommand(APP_COMMAND.FIND);
  drawPages("task-invites", ran);
  runAppCommand(APP_COMMAND.FIND);

  expect(ran).toEqual(["task-seats", "task-invites", "task-seats", "task-invites"]);
});

function PinsPage({ ran }: { ran: string[] }): null {
  useAppKeymap(true);
  useAppCommand(APP_COMMAND.TOGGLE_COMMENT_PINS, () => ran.push("toggled"));

  return null;
}

function pressShiftC(target: EventTarget): void {
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "C",
      code: "KeyC",
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    }),
  );
}

test("Shift+C toggles comment pins from the page, and types a C in a field rather than toggling", () => {
  const host = document.createElement("div");
  const field = document.createElement("textarea");
  host.append(field);
  document.body.append(host);
  root = createRoot(document.createElement("div"));
  const ran: string[] = [];

  act(() =>
    root?.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(PinsPage, { ran }),
      ),
    ),
  );
  pressShiftC(document.body);
  pressShiftC(field);
  host.remove();

  expect(ran).toEqual(["toggled"]);
});
