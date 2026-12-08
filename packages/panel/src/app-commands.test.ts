// @vitest-environment jsdom

import { APP_COMMAND } from "@repo/settings/shortcuts";
import { KeptPane } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { runAppCommand, useAppCommand } from "./app-commands.js";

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
