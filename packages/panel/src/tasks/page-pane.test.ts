// @vitest-environment jsdom

import { standalonePageDocument } from "@repo/features/standalone-page-document";
import { TASK_CALL_FAILURE } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { copyingInto, fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { newestToastSays } from "../testing/toast.js";
import { forgetToasts } from "../toast.js";
import { ToastHost } from "../toast-host.js";
import { PagePane } from "./page-pane.js";
import { askPageVersion } from "./page-section-ask.js";

const PLACE = { taskId: "task-1" };

const PAGE = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  title: "Q3 plan: what's next?",
  version: 2,
  at: 1,
};

const FIRST_SOURCE = { lines: [[{ text: "<h1>First</h1>" }], [], [{ text: "<p>Ship it.</p>" }]] };

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  forgetToasts();
  document.body.replaceChildren();
});

async function mountPage() {
  const copied: string[] = [];
  const saved: { readonly name: string; readonly text: string }[] = [];

  fakeAppPlatform({
    ...QUIET_PANEL,
    ...copyingInto(copied),
    saveFile: (file) => {
      saved.push(file);

      return Promise.resolve(true);
    },
  });
  fakeActs({
    act: (request) => {
      if (request.kind !== ACT_KIND.TASKS_PAGE_SOURCE) {
        return Promise.resolve({ status: FAKE_ANSWER.UNKNOWN_ACT });
      }

      return Promise.resolve({
        status: FAKE_ANSWER.DONE,
        value:
          request.payload.version === 1 ? FIRST_SOURCE : { failure: TASK_CALL_FAILURE.UNANSWERED },
      });
    },
  });
  handState({}, {});

  const drawn = createRoot(document.body.appendChild(document.createElement("div")));
  root = drawn;
  act(() =>
    drawn.render(
      withQueryClient([
        createElement(PagePane, { key: "page", place: PLACE, page: PAGE, findActive: false }),
        createElement(ToastHost, { key: "toasts" }),
      ]),
    ),
  );
  await settleQueries();

  return { copied, saved };
}

async function press(label: string): Promise<void> {
  const target = [...document.querySelectorAll<HTMLElement>("button, [role=menuitem]")].find(
    (each) => each.getAttribute("aria-label") === label || each.textContent === label,
  );

  if (target === undefined) throw new Error(`Nothing reads ${label}.`);
  act(() => target.click());
  await settleQueries();
}

test("From the page's preview, its menu copies the shown version's source and downloads it as the styled page Slack attaches", async () => {
  const { copied, saved } = await mountPage();
  const source = "<h1>First</h1>\n\n<p>Ship it.</p>";

  await press("Page actions");
  await press("Earlier version");
  await press("Copy source");
  expect(copied).toEqual([source]);

  await press("Page actions");
  await press("Download HTML");
  expect(saved).toEqual([
    { name: "q3-plan-what-s-next.html", text: standalonePageDocument(PAGE.title, source) },
  ]);
});

test("A download whose source cannot be read says so and saves nothing", async () => {
  const { saved } = await mountPage();

  await press("Page actions");
  await press("Download HTML");
  expect(newestToastSays()).toContain("Couldn't load the page's source.");
  expect(saved).toEqual([]);
});

test("A page opened at an earlier version never loads the latest one first, and stays at that version", async () => {
  const observer = new MutationObserver(() => undefined);
  observer.observe(document.body, {
    subtree: true,
    attributeFilter: ["src"],
    attributeOldValue: true,
  });
  const loadedFirst: (string | null)[] = [];

  const keep = (records: MutationRecord[]) =>
    loadedFirst.push(...records.map((record) => record.oldValue));

  askPageVersion(PAGE.id, 1);
  const mounting = mountPage();
  keep(observer.takeRecords());
  await mounting;
  keep(observer.takeRecords());
  observer.disconnect();

  expect(loadedFirst).toEqual([]);
  expect(document.querySelector("iframe")?.getAttribute("src")).toMatch(/\/1$/);
});
