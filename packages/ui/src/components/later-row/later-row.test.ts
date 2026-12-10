// @vitest-environment jsdom

import { LATER_SUBJECT } from "@repo/features/later-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { List } from "../list-row/list-row.js";
import { type LaterKnownRow, LaterRow } from "./later-row.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const NOW = Date.UTC(2026, 11, 8, 14, 0);
const HOUR = 60 * 60 * 1000;

const roots: Root[] = [];

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function laterRow(id: string, remindAt: number | null): LaterKnownRow {
  return {
    id,
    savedAt: NOW - 2 * HOUR,
    remindAt,
    completedAt: null,
    subject: {
      kind: LATER_SUBJECT.MESSAGE,
      messageId: `${id}-message`,
      agentId: "agent",
      chatId: null,
      threadRoot: null,
      itemId: "item",
      taskId: null,
      title: `Release ${id}`,
      authorName: "Ada",
      authorUserId: null,
      preview: "Ship it?",
      sentAt: NOW - 3 * HOUR,
    },
  };
}

function drawRows(rows: readonly LaterKnownRow[], heard: unknown[]): void {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      createElement(List, {
        label: "Later",
        children: rows.map((row) =>
          createElement(LaterRow, {
            key: row.id,
            row,
            now: NOW,
            doors: {
              onRemind: (at) => heard.push({ remind: row.id, at }),
              onPick: () => heard.push({ pick: row.id }),
              onRemove: () => heard.push({ remove: row.id }),
              onOpen: () => heard.push({ open: row.id }),
            },
          }),
        ),
      }),
    ),
  );
}

function rowOf(title: string): HTMLElement {
  const row = [...document.querySelectorAll<HTMLElement>("li")].find((each) =>
    each.textContent?.includes(title),
  );

  return row ?? expect.fail(`no row titled ${title}`);
}

function pressNamed(name: string, within: ParentNode = document): void {
  const found = [...within.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent?.trim()) === name,
  );

  act(() => (found ?? expect.fail(`nothing named ${name}`)).click());
}

function key(name: string): void {
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
    );
  });
}

test("a row says whether it is overdue or set aside, and each action hands its door that row", () => {
  const heard: unknown[] = [];
  drawRows([laterRow("due", NOW - HOUR), laterRow("aside", null)], heard);

  expect(rowOf("Release due").textContent).toContain("Overdue");
  expect(rowOf("Release aside").textContent).toContain("Later");
  expect(rowOf("Release aside").textContent).toContain("Ada: Ship it?");

  pressNamed("Later item actions", rowOf("Release due"));
  expect(document.activeElement?.textContent).toContain("Later");
  key("ArrowRight");
  pressNamed("Just set aside");

  pressNamed("Later item actions", rowOf("Release aside"));
  pressNamed("Remove from Later");

  pressNamed("Later item actions", rowOf("Release aside"));
  pressNamed("Open");

  expect(heard).toEqual([{ remind: "due", at: null }, { remove: "aside" }, { open: "aside" }]);
});
