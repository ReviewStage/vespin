import "../src/app/app.css";
import { LIVE_READ } from "@repo/features/live-wire";
import type { MemorySummary } from "@repo/features/memory-wire";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { WORKSPACE_OWN_MEMORIES } from "@repo/host/app-state";
import { MemorySection, WORKSPACE_MEMORY_SCOPE } from "@repo/panel/settings/memory-page";
import { signedInAs } from "@repo/panel/testing/app-state";
import { withQueryClient, writeAppState } from "@repo/panel/testing/copy-feedback";
import { PageScrollContext } from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const WORKSPACE: Workspace = {
  id: "workspace-1",
  name: "Acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const MEMORY: MemorySummary = {
  id: "memory-1",
  text: "The release train leaves on Tuesday.",
  keptBy: null,
  forgettable: true,
  createdAt: 1,
  updatedAt: 1,
  source: { agentId: "agent-1", messageId: null, taskId: "task-1", taskName: "Release train" },
  recalls30d: 0,
  lastRecalledAt: null,
};

function wordsBox(line: Element, words: string): DOMRect {
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);

  while (walker.nextNode()) {
    const text = walker.currentNode;
    const at = text.textContent?.indexOf(words) ?? -1;

    if (at === -1) continue;

    const range = document.createRange();
    range.setStart(text, at);
    range.setEnd(text, at + words.length);

    return range.getBoundingClientRect();
  }

  return expect.fail(`No "${words}".`);
}

test("a memory's source starts flush left on its own line, and a space after its keeper on one", () => {
  const scroller = document.body.appendChild(document.createElement("div"));
  Object.assign(scroller.style, { height: "600px", overflow: "auto" });
  const page = scroller.appendChild(document.createElement("div"));
  const root = createRoot(page);

  onTestFinished(() => {
    act(() => root.unmount());
    scroller.remove();
  });

  writeAppState({
    ...signedInAs({ id: "user-ada", email: "ada@example.com", name: "Ada" }),
    [LIVE_READ.MEMORIES]: { [WORKSPACE.id]: { [WORKSPACE_OWN_MEMORIES]: { rows: [MEMORY] } } },
  });
  act(() =>
    root.render(
      withQueryClient(
        h(
          PageScrollContext,
          { value: { scroller: { current: scroller }, shiftedBy: { current: null } } },
          h(MemorySection, {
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

  const line = page.querySelector(".ui-settings-row-state") ?? expect.fail("No saved line.");
  const keeper = line.querySelector("[data-actor-ref]") ?? expect.fail("No keeper.");

  const laidOut = (width: number) => {
    scroller.style.width = `${width}px`;

    return {
      saved: wordsBox(line, "Saved"),
      keeper: keeper.getBoundingClientRect(),
      from: wordsBox(line, "from"),
    };
  };

  const wide = laidOut(900);
  expect(wide.from.top).toBe(wide.saved.top);
  expect(wide.from.left).toBeGreaterThan(wide.keeper.right + 2);

  const narrow = laidOut(340);
  expect(narrow.from.top).toBeGreaterThanOrEqual(narrow.saved.bottom);
  expect(narrow.from.left).toBe(narrow.saved.left);
});
