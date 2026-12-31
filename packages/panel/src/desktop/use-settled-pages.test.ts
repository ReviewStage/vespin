// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { SettledPages } from "@repo/features/settled-paging";
import { COMPLETED_WINDOW, settledMillisPaged } from "@repo/features/tasks-page-model";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import { testQueryClientNow, withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { useSettledPages } from "./use-settled-pages.js";

const DAY = 24 * 60 * 60 * 1000;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  testQueryClientNow().clear();
  vi.restoreAllMocks();
});

test("at the list's end, Past week asks for no page, Past month chosen next reads to thirty days, and All chosen after it reads on from there", async () => {
  const asked: (number | undefined)[] = [];
  const now = Date.now();

  fakeActPort({
    "tasks.settledPage": async ({ before }) => {
      const age = before === undefined ? undefined : Math.round((now - before.finishedAt) / DAY);
      asked.push(age);

      return { next: { finishedAt: now - ((age ?? 0) + 20) * DAY, taskId: "task-invites" } };
    },
  });
  writeAppState(signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" }));
  let pages: SettledPages | undefined;

  function Paged({ millis }: { millis: number | undefined }): null {
    pages = useSettledPages("workspace-relay", millis).pages;

    return null;
  }

  const show = async (completed: Parameters<typeof settledMillisPaged>[1]["completed"]) => {
    root ??= createRoot(globalThis.document.createElement("div"));
    await act(async () => {
      root?.render(
        withQueryClient(createElement(Paged, { millis: settledMillisPaged({}, { completed }) })),
      );
    });
  };

  const reachEnd = () => act(async () => pages?.onRunEnd(true));

  await show(COMPLETED_WINDOW.PAST_WEEK);
  await reachEnd();
  assert.deepEqual(asked, []);

  await show(COMPLETED_WINDOW.PAST_MONTH);
  assert.deepEqual(asked, [undefined, 20]);
  await reachEnd();
  assert.deepEqual(asked, [undefined, 20], "nothing past thirty days");

  await show(COMPLETED_WINDOW.ALL);
  assert.deepEqual(asked, [undefined, 20, 40]);
});
