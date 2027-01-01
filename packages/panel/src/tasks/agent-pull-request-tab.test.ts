// @vitest-environment jsdom

import "../testing/match-media.js";
import {
  PICTURE_COMMENTS_CHECKS,
  PICTURE_COMMENTS_CONVERSATION,
  PICTURE_COMMENTS_OVERVIEW,
} from "@repo/demo/picture-comments-review";
import { CHANGED_FILE_STATUS, type ConversationEntry } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { SURFACE_KIND, SURFACE_PLATFORM, SURFACE_SOURCE } from "@repo/features/surface-open";
import { Effect } from "effect";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import type { DiffListProps, DiffViewModule } from "../diff-view/contract.js";
import { SHELL_ROOM } from "../shell-room.js";
import { ShellRoomContext } from "../stage-room.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { openedSpans, recordedInWindow, recordedSpans } from "../testing/recorded-spans.js";
import { landedBundles, onSideBundles } from "../testing/side-bundles.js";
import { agentsControl } from "../testing/tasks-control.js";
import { PullRequestTab } from "./agent-pull-request-tab.js";
import { PULL_REQUEST_VIEW, type PullRequestView } from "./task-tab-model.js";

const WORKSPACE_ID = "workspace-stage";
const TASK_REPOSITORY = "acme/web";
const OTHER_REPOSITORY = "acme/api";
const HEAD_SHA = "a".repeat(40);
const PATH = "src/seats.ts";
const BEFORE = "one\ntwo\nthree\nfour\nfive\n";
const AFTER = "one\ntwo\nthree\n4\nfive\n";

const CONTROL = agentsControl();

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

const diffs = drawnDiffs();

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

const ONE_FILE_CHANGED = {
  pullRequest: {
    repository: TASK_REPOSITORY,
    url: `https://github.com/${TASK_REPOSITORY}/pull/${PULL_REQUEST_NUMBER}`,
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
};

async function drawnIn(
  room: (typeof SHELL_ROOM)[keyof typeof SHELL_ROOM],
  conversation: readonly ConversationEntry[] = [],
  changes: typeof ONE_FILE_CHANGED | { readonly pullRequest: null } = ONE_FILE_CHANGED,
) {
  fakeActPort({});
  handState(
    {},
    {
      [LIVE_READ.REPOSITORY_PULL_REQUEST]: heldRows(PICTURE_COMMENTS_OVERVIEW),
      [LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS]: heldRows(PICTURE_COMMENTS_CHECKS),
      [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: heldRows(changes),
      [LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION]: heldRows({
        pullRequest: { ...PICTURE_COMMENTS_CONVERSATION.pullRequest, conversation },
      }),
    },
  );

  const onView = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  const show = async (
    shown: boolean,
    workspaceId = WORKSPACE_ID,
    view: PullRequestView = PULL_REQUEST_VIEW.CONVERSATION,
  ) => {
    act(() =>
      root.render(
        withQueryClient(
          createElement(
            ShellRoomContext,
            { value: room },
            createElement(PullRequestTab, {
              pullRequest: {
                workspaceId,
                repository: TASK_REPOSITORY,
                number: PULL_REQUEST_NUMBER,
              },
              taskId: "task-1",
              control: agentsControl(),
              shown,
              repository: TASK_REPOSITORY,
              tree: { open: false, onToggle: () => undefined },
              view,
              onView,
            }),
          ),
        ),
      ),
    );
    await settleQueries();
  };

  await show(true);

  const page = host.querySelector('[aria-label="Pull request conversation"]');

  const rows = [
    ...(page?.querySelectorAll<HTMLButtonElement>('[aria-label="Checks and files"] button') ?? []),
  ];

  return { host, page, rows, onView, show };
}

test("a phone's pull request is one page whose rows push Checks and Files", async () => {
  const { host, page, rows, onView } = await drawnIn(SHELL_ROOM.NARROW);

  expect(host.querySelector('[role="tablist"]')).toBeNull();

  const landmarks = new Set(["HEADER", "Description", "Checks and files", "Conversation"]);

  const order = [...(page?.querySelectorAll("header, section") ?? [])].flatMap((part) => {
    const name = part.getAttribute("aria-label") ?? part.tagName;

    return landmarks.has(name) ? [name] : [];
  });

  expect(order).toEqual([...landmarks]);
  expect(page?.querySelector("header .merge-control")).not.toBeNull();
  expect(rows).toHaveLength(2);

  for (const row of rows) act(() => row.click());

  expect(onView.mock.calls).toEqual([[PULL_REQUEST_VIEW.CHECKS], [PULL_REQUEST_VIEW.FILES]]);
});

test("a wide room keeps the pull request's three tabs under its header", async () => {
  const { host, page, rows } = await drawnIn(SHELL_ROOM.WIDE);

  expect(host.querySelectorAll('[role="tab"]')).toHaveLength(3);
  expect(page?.querySelector("header")).toBeNull();
  expect(rows).toHaveLength(0);
});

test("a pull request out of view keeps what it last drew", async () => {
  const { host, show } = await drawnIn(SHELL_ROOM.WIDE);
  const drawn = host.querySelector(".merge-control");
  const words = host.textContent;

  expect(drawn).not.toBeNull();
  await show(false);
  expect(host.querySelector(".merge-control")).toBe(drawn);
  expect(host.textContent).toBe(words);
});

test("a pull request of another workspace shows none of the one drawn before it", async () => {
  const { host, show } = await drawnIn(SHELL_ROOM.WIDE);

  expect(host.querySelector(".merge-control")).not.toBeNull();
  await show(true, "workspace-other");
  expect(host.querySelector(".merge-control")).toBeNull();
});

test("a phone's changed files are a searchable list that opens one file with its neighbors", async () => {
  fakeActPort({});

  const files = ["src/seats.ts", "src/rows.ts", "docs/seats.md"].map((path) => ({
    path,
    previousPath: null,
    status: CHANGED_FILE_STATUS.MODIFIED,
    additions: 1,
    deletions: 1,
    patch: "@@ -4 +4 @@\n-four\n+4",
    omitted: null,
  }));

  handState(
    {},
    {
      [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: heldRows({
        pullRequest: {
          repository: TASK_REPOSITORY,
          url: `https://github.com/${TASK_REPOSITORY}/pull/${PULL_REQUEST_NUMBER}`,
          headSha: HEAD_SHA,
          files,
          truncated: false,
        },
      }),
    },
  );

  const bundles = await Effect.runPromise(
    landedBundles({ diffView: () => Promise.resolve(diffs.module) }),
  );

  function Tab(): React.JSX.Element {
    const [file, setFile] = useState<string | undefined>(undefined);

    return createElement(PullRequestTab, {
      pullRequest: {
        workspaceId: WORKSPACE_ID,
        repository: TASK_REPOSITORY,
        number: PULL_REQUEST_NUMBER,
      },
      taskId: "task-1",
      control: CONTROL,
      shown: true,
      repository: TASK_REPOSITORY,
      tree: { open: false, onToggle: () => undefined },
      view: PULL_REQUEST_VIEW.FILES,
      file,
      onView: (_view, next) => setFile(next),
    });
  }

  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        onSideBundles(
          bundles,
          createElement(ShellRoomContext, { value: SHELL_ROOM.NARROW }, createElement(Tab)),
        ),
      ),
    ),
  );
  await settleQueries();

  const rows = () => [
    ...host.querySelectorAll<HTMLButtonElement>('ul[aria-label="Changed files"] button'),
  ];

  const names = () => rows().map((row) => row.querySelector(".ui-list-row-title")?.textContent);

  const drawn = (path: string) =>
    vi.waitFor(() => expect(diffs.now().files.map((each) => each.path)).toEqual([path]));

  const step = (label: string) =>
    act(() => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)?.click());

  expect(names()).toEqual(["seats.md", "rows.ts", "seats.ts"]);

  const search = host.querySelector<HTMLInputElement>('input[aria-label="Find a file"]');
  const typed = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

  act(() => {
    typed?.call(search, "src/");
    search?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(names()).toEqual(["rows.ts", "seats.ts"]);

  await act(async () => rows()[0]?.click());
  await drawn("src/rows.ts");

  step("Next file");
  await drawn("src/seats.ts");

  step("Previous file");
  step("Previous file");
  await drawn("docs/seats.md");
});

test("a pull request's conversation and its changed files each time their own open, and again when its tab is switched back to", async () => {
  const recorded = recordedSpans(SURFACE_PLATFORM.DESKTOP);
  const { show } = await drawnIn(SHELL_ROOM.WIDE);
  await show(true, WORKSPACE_ID, PULL_REQUEST_VIEW.FILES);
  await show(false, WORKSPACE_ID, PULL_REQUEST_VIEW.FILES);
  await show(true, WORKSPACE_ID, PULL_REQUEST_VIEW.FILES);

  const opens = openedSpans(recorded);
  expect(opens.map(({ source: _source, ...each }) => each)).toEqual([
    { kind: SURFACE_KIND.PULL_REQUEST, switched: true, rows: 0 },
    { kind: SURFACE_KIND.CHANGES, switched: true, rows: 1 },
    { kind: SURFACE_KIND.CHANGES, switched: true, rows: 1 },
  ]);
  expect(opens.at(-1)?.source).toBe(SURFACE_SOURCE.LOCAL);
  expect(JSON.stringify(recorded.map((span) => span.attributes()))).not.toMatch(
    new RegExp([TASK_REPOSITORY, PATH, WORKSPACE_ID].join("|"), "u"),
  );
});

test("a conversation opened with bots hidden counts only the entries it draws", async () => {
  localStorage.setItem("app.conversation-filters", JSON.stringify({ hideBots: true }));
  onTestFinished(() => localStorage.removeItem("app.conversation-filters"));

  const recorded = recordedInWindow(SURFACE_PLATFORM.DESKTOP);
  const { conversation } = PICTURE_COMMENTS_CONVERSATION.pullRequest;
  const written = conversation.filter((entry) => !entry.by.bot).length;
  await drawnIn(SHELL_ROOM.WIDE, conversation);

  expect(written).toBeLessThan(conversation.length);
  expect(openedSpans(recorded).map(({ rows }) => rows)).toEqual([written]);
});

test("changes answered with no pull request time their open with no rows", async () => {
  const recorded = recordedSpans(SURFACE_PLATFORM.DESKTOP);
  const { show } = await drawnIn(SHELL_ROOM.WIDE, [], { pullRequest: null });
  await show(true, WORKSPACE_ID, PULL_REQUEST_VIEW.FILES);

  expect(
    openedSpans(recorded)
      .filter(({ kind }) => kind === SURFACE_KIND.CHANGES)
      .map(({ rows }) => rows),
  ).toEqual([0]);
});
