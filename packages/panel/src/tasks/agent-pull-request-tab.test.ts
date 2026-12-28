// @vitest-environment jsdom

import "../testing/match-media.js";
import {
  PICTURE_COMMENTS_CHECKS,
  PICTURE_COMMENTS_CONVERSATION,
  PICTURE_COMMENTS_OVERVIEW,
} from "@repo/demo/picture-comments-review";
import { CHANGED_FILE_STATUS } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DiffListProps, DiffViewModule } from "../diff-view/contract.js";
import { SHELL_ROOM } from "../shell-room.js";
import { ShellRoomContext } from "../stage-room.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { landedBundles, onSideBundles } from "../testing/side-bundles.js";
import { agentsControl } from "../testing/tasks-control.js";
import { PullRequestTab } from "./agent-pull-request-tab.js";
import { PULL_REQUEST_VIEW } from "./task-tab-model.js";

const WORKSPACE_ID = "workspace-stage";
const TASK_REPOSITORY = "acme/web";
const OTHER_REPOSITORY = "acme/api";
const HEAD_SHA = "a".repeat(40);
const PATH = "src/seats.ts";
const BEFORE = "one\ntwo\nthree\nfour\nfive\n";
const AFTER = "one\ntwo\nthree\n4\nfive\n";

const roots: Root[] = [];

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function drawnDiffs() {
  let drawn: DiffListProps | undefined;

  const module: DiffViewModule = {
    mount: () => {
      throw new Error("The files list draws no single diff.");
    },
    mountFile: () => {
      throw new Error("The files list draws no single file.");
    },
    mountList: (element, props) => {
      drawn = props;
      element.append(...props.files.map((file) => props.renderHeader(file.path)));

      return {
        update: (next) => {
          drawn = next;
        },
        reveal: () => undefined,
        revealLine: () => undefined,
        revealLines: () => undefined,
        unmount: () => element.replaceChildren(),
      };
    },
  };

  return {
    module,
    now: () => {
      if (drawn === undefined) throw new Error("The files list is not drawn.");

      return drawn;
    },
  };
}

test("a pull request outside the task's repository expands its unchanged lines", async () => {
  fakeActPort({});
  handState(
    {},
    {
      [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: {
        [WORKSPACE_ID]: {
          [OTHER_REPOSITORY]: {
            "7": {
              rows: {
                pullRequest: {
                  repository: OTHER_REPOSITORY,
                  url: `https://github.com/${OTHER_REPOSITORY}/pull/7`,
                  headSha: HEAD_SHA,
                  files: [
                    {
                      path: PATH,
                      previousPath: null,
                      status: CHANGED_FILE_STATUS.MODIFIED,
                      additions: 1,
                      deletions: 1,
                      patch: "@@ -4 +4 @@\n-four\n+4",
                      omitted: null,
                    },
                  ],
                  truncated: false,
                },
              },
            },
          },
        },
      },
      [LIVE_READ.REPOSITORY_FILE]: {
        [WORKSPACE_ID]: {
          [OTHER_REPOSITORY]: {
            [HEAD_SHA]: {
              [PATH]: {
                rows: {
                  text: { repository: OTHER_REPOSITORY, branch: "seats", path: PATH, text: AFTER },
                  commit: HEAD_SHA,
                },
              },
            },
          },
        },
      },
    },
  );

  const diffs = drawnDiffs();

  const bundles = await Effect.runPromise(
    landedBundles({ diffView: () => Promise.resolve(diffs.module) }),
  );

  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        onSideBundles(
          bundles,
          createElement(PullRequestTab, {
            pullRequest: { workspaceId: WORKSPACE_ID, repository: OTHER_REPOSITORY, number: 7 },
            taskId: "task-1",
            control: agentsControl(),
            shown: true,
            repository: TASK_REPOSITORY,
            tree: { open: false, onToggle: () => undefined },
            view: PULL_REQUEST_VIEW.FILES,
            onView: () => undefined,
          }),
        ),
      ),
    ),
  );
  await settleQueries();
  await vi.waitFor(() => expect(diffs.now().files[0]?.expandable).toBe(true));

  const expand = host.querySelector<HTMLButtonElement>('button[aria-label="Expand full file"]');
  await act(async () => expand?.click());
  await vi.waitFor(() =>
    expect(diffs.now().files[0]?.whole).toEqual({ before: BEFORE, after: AFTER }),
  );
});

const PULL_REQUEST_NUMBER = 7;

function heldRows<Rows>(rows: Rows) {
  return { [WORKSPACE_ID]: { [TASK_REPOSITORY]: { [PULL_REQUEST_NUMBER]: { rows } } } };
}

async function drawnIn(room: (typeof SHELL_ROOM)[keyof typeof SHELL_ROOM]) {
  fakeActPort({});
  handState(
    {},
    {
      [LIVE_READ.REPOSITORY_PULL_REQUEST]: heldRows(PICTURE_COMMENTS_OVERVIEW),
      [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: heldRows(PICTURE_COMMENTS_CHECKS),
      [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: heldRows({
        pullRequest: { ...PICTURE_COMMENTS_CONVERSATION.pullRequest, conversation: [] },
      }),
    },
  );

  const onView = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(
          ShellRoomContext,
          { value: room },
          createElement(PullRequestTab, {
            pullRequest: {
              workspaceId: WORKSPACE_ID,
              repository: TASK_REPOSITORY,
              number: PULL_REQUEST_NUMBER,
            },
            taskId: "task-1",
            control: agentsControl(),
            shown: true,
            repository: TASK_REPOSITORY,
            tree: { open: false, onToggle: () => undefined },
            view: PULL_REQUEST_VIEW.CONVERSATION,
            onView,
          }),
        ),
      ),
    ),
  );
  await settleQueries();

  const page = host.querySelector('[aria-label="Pull request conversation"]');

  const rows = [
    ...(page?.querySelectorAll<HTMLButtonElement>(
      '[aria-label="Checks, chapters, and files"] button',
    ) ?? []),
  ];

  return { host, page, rows, onView };
}

test("a phone's pull request is one page whose rows push Checks, Chapters, and Files", async () => {
  const { host, page, rows, onView } = await drawnIn(SHELL_ROOM.NARROW);

  expect(host.querySelector('[role="tablist"]')).toBeNull();

  const landmarks = new Set([
    "HEADER",
    "Description",
    "Checks, chapters, and files",
    "Conversation",
  ]);

  const order = [...(page?.querySelectorAll("header, section") ?? [])].flatMap((part) => {
    const name = part.getAttribute("aria-label") ?? part.tagName;

    return landmarks.has(name) ? [name] : [];
  });

  expect(order).toEqual([...landmarks]);
  expect(page?.querySelector("header .merge-control")).not.toBeNull();
  expect(rows).toHaveLength(3);

  for (const row of rows) act(() => row.click());

  expect(onView.mock.calls).toEqual([
    [PULL_REQUEST_VIEW.CHECKS],
    [PULL_REQUEST_VIEW.CHAPTERS],
    [PULL_REQUEST_VIEW.FILES],
  ]);
});

test("a wide room keeps the pull request's four tabs under its header", async () => {
  const { host, page, rows } = await drawnIn(SHELL_ROOM.WIDE);

  expect(host.querySelectorAll('[role="tab"]')).toHaveLength(4);
  expect(page?.querySelector("header")).toBeNull();
  expect(rows).toHaveLength(0);
});
