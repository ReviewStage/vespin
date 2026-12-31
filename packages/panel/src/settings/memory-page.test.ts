// @vitest-environment jsdom

import { LIVE_READ } from "@repo/features/live-wire";
import type { MemorySummary } from "@repo/features/memory-wire";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { WORKSPACE_OWN_MEMORIES } from "@repo/host/app-state";
import { PageScrollContext } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { signedInAs } from "../testing/app-state.js";
import { withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { MemorySection, WORKSPACE_MEMORY_SCOPE } from "./memory-page.js";

const WORKSPACE: Workspace = {
  id: "workspace-1",
  name: "Acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const MEMORY_COUNT = 500;

const MEMORIES: readonly MemorySummary[] = Array.from({ length: MEMORY_COUNT }, (_, index) => ({
  id: `memory-${index}`,
  text: `Fact **${index}** about the \`build\` and [docs](https://example.com/${index}).`,
  keptBy: null,
  forgettable: true,
  createdAt: 1,
  updatedAt: 1,
  source: null,
  recalls30d: 0,
  lastRecalledAt: null,
}));

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function laidOutScroller(): HTMLElement {
  const box = document.createElement("div");
  Object.defineProperty(box, "clientHeight", { get: () => 600 });
  Object.defineProperty(box, "clientWidth", { get: () => 600 });
  box.getBoundingClientRect = () => new DOMRect(0, 0, 600, 600);
  document.body.append(box);

  return box;
}

function mountMemories(memories: readonly MemorySummary[] = MEMORIES): HTMLElement {
  const scroller = laidOutScroller();
  const container = document.createElement("div");
  scroller.append(container);
  writeAppState({
    ...signedInAs({ id: "user-ada", email: "ada@example.com", name: "Ada" }),
    [LIVE_READ.MEMORIES]: { [WORKSPACE.id]: { [WORKSPACE_OWN_MEMORIES]: { rows: memories } } },
  });
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(
          PageScrollContext,
          { value: { scroller: { current: scroller }, shiftedBy: { current: null } } },
          createElement(MemorySection, {
            signedIn: true,
            scope: WORKSPACE_MEMORY_SCOPE,
            workspace: WORKSPACE,
            readerId: "user-ada",
            workspacesFailed: false,
            onRetryWorkspaces: undefined,
          }),
        ),
      ),
    ),
  );

  return container;
}

const rowBoxes = (within: ParentNode) =>
  within.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');

function search(page: HTMLElement, words: string): void {
  const field = page.querySelector<HTMLInputElement>('input[placeholder="Search memories"]');
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

  act(() => {
    setValue?.call(field, words);
    field?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

test("a long memory list mounts only the rows in view, and search still finds one off screen", () => {
  const page = mountMemories();

  expect(rowBoxes(page).length).toBeGreaterThan(0);
  expect(rowBoxes(page).length).toBeLessThan(MEMORY_COUNT / 10);
  expect(page.textContent).not.toContain("Fact 499 ");

  search(page, "499");

  expect(rowBoxes(page).length).toBe(1);
  expect(page.textContent).toContain("499");
});

function sectionTitled(page: HTMLElement, title: string): HTMLElement | undefined {
  return (
    [...page.querySelectorAll("h2")]
      .find((heading) => heading.textContent === title)
      ?.closest("section") ?? undefined
  );
}

test("pinned memories stand in their own section above the others, which search can empty", () => {
  const page = mountMemories(
    MEMORIES.map((memory, index) => (index === 3 ? { ...memory, pinned: true } : memory)),
  );

  expect(rowBoxes(sectionTitled(page, "Pinned") ?? page).length).toBe(1);
  expect(sectionTitled(page, "Pinned")?.textContent).toContain("Fact 3 ");
  expect(sectionTitled(page, "Other memories")?.textContent).not.toContain("Fact 3 ");

  search(page, "499");

  expect(sectionTitled(page, "Pinned")).toBeUndefined();
  expect(sectionTitled(page, "Other memories")).toBeUndefined();
  expect(rowBoxes(page).length).toBe(1);
});

test("a memory last recalled before the counted days shows only that date", () => {
  const [memory] = MEMORIES;
  const lastRecalledAt = Date.now() - 2 * 3_600_000;

  const shown = (over: Partial<MemorySummary>) =>
    mountMemories(memory === undefined ? [] : [{ ...memory, ...over }]).textContent;

  expect(shown({})).toContain("Never recalled");

  const dated = shown({ lastRecalledAt });
  expect(dated).toContain("Last 2h ago");
  expect(dated).not.toMatch(/No recalls|0 recalls|Never recalled/);

  expect(shown({ recalls30d: 3, lastRecalledAt })).toContain("3 recallsLast 2h ago");
});
