// @vitest-environment jsdom

import "../testing/match-media.js";
import { CHANGED_FILE_STATUS } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DiffListProps, DiffViewModule } from "../diff-view/contract.js";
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
