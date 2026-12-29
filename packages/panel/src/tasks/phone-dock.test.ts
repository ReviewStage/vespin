// @vitest-environment jsdom

import { CHECK_SUMMARY, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { withQueryClient } from "../testing/copy-feedback.js";
import { PhoneDock } from "./phone-dock.js";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function drawn(props: ComponentProps<typeof PhoneDock>): HTMLElement {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(PhoneDock, props))));

  return container;
}

function chips(container: HTMLElement): readonly HTMLButtonElement[] {
  return [...container.querySelectorAll<HTMLButtonElement>("ul button")];
}

const QUIET = { approvals: undefined, threads: undefined, onRoom: () => undefined } as const;

const PULL_REQUEST = {
  number: 42,
  title: "Fix the refresh",
  url: "https://github.com/acme/app/pull/42",
  state: PULL_REQUEST_STATE.OPEN,
  checks: CHECK_SUMMARY.PASSING,
  additions: 1,
  deletions: 1,
  changedFiles: 1,
} as const;

test("a phone's docks stand in one row: approval, pull request, then queue, each with its press", () => {
  const onShow = vi.fn();
  const openGitHub = vi.fn();

  const container = drawn({
    ...QUIET,
    approvals: { waiting: 1, onShow },
    pullRequests: {
      docked: [{ pullRequest: PULL_REQUEST, branch: null, current: true }],
      doors: { openGitHub, copy: () => undefined },
    },
    queue: { count: 2, editing: false, rows: "The queued rows" },
  });

  const [approval, pullRequest, queue] = chips(container);

  expect(chips(container)).toHaveLength(3);
  expect(container.querySelectorAll("ul")).toHaveLength(1);
  expect(approval?.textContent).toContain("Approval");
  expect(pullRequest?.textContent).toContain("#42");
  expect(queue?.textContent).toContain("2 queued");

  act(() => approval?.click());
  act(() => pullRequest?.click());
  expect(onShow).toHaveBeenCalledOnce();
  expect(openGitHub).toHaveBeenCalledExactlyOnceWith(PULL_REQUEST.url);

  expect(container.textContent).not.toContain("The queued rows");
  act(() => queue?.click());
  expect(container.textContent).toContain("The queued rows");
  expect(queue?.getAttribute("aria-expanded")).toBe("true");
});

test("a phone's queue stands open while one of its messages is edited", () => {
  const container = drawn({
    ...QUIET,
    queue: { count: 1, editing: true, rows: "The queued rows" },
  });

  expect(container.textContent).toContain("The queued rows");
});

test("a phone with nothing docked draws no row", () => {
  expect(drawn({ ...QUIET, approvals: { waiting: 0, onShow: () => undefined } }).innerHTML).toBe(
    "",
  );
});
