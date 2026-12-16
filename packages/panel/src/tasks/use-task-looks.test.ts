// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  FAILURE_CONDITION,
  FAILURE_KIND,
  type ShownFailureReport,
} from "@repo/features/shown-failure";
import type { Task } from "@repo/features/task-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { installShownFailureReporter } from "../failure-report.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { standingToastWords } from "../testing/toast.js";
import { forgetToasts } from "../toast.js";
import { ToastHost } from "../toast-host.js";
import { useTaskLooks } from "./use-task-looks.js";

const REFUSED = "Couldn't mark this task as read.";

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  forgetToasts();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

function taskNamed(id: string, name: string): Task {
  return {
    id,
    workspaceId: "workspace-personal",
    name,
    createdAt: 1,
    updatedAt: 2,
    repository: null,
    description: { body: "", assumptions: [] },
  };
}

const INVITES = taskNamed("7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10", "Teammate invitations");

const EXPORTS = taskNamed("2d4e6f80-1a3b-4c5d-8e9f-0a1b2c3d4e5f", "Workspace exports");

const BILLING = taskNamed("9f8e7d6c-5b4a-4321-8fed-cba987654321", "Billing page");

function Looking({ task }: { task: Task }): null {
  useTaskLooks(task, "reader-fixture");

  return null;
}

async function opened(task: Task): Promise<void> {
  await act(async () => {
    root?.render(
      withQueryClient(
        createElement(Fragment, null, createElement(Looking, { task }), createElement(ToastHost)),
      ),
    );
  });
}

test("a service that refuses read marks stands one toast however many tasks are opened", async () => {
  fakeActPort({ [ACT_KIND.TASKS_MARK_READ]: () => Promise.resolve(false) });
  root = createRoot(document.body.appendChild(document.createElement("div")));

  await opened(INVITES);
  await opened(EXPORTS);
  await opened(BILLING);

  assert.deepEqual(standingToastWords(), [REFUSED]);
});

test("a refused read mark is reported as a refusal rather than an unexpected unnamed error", async () => {
  const reports: ShownFailureReport[] = [];

  const uninstall = installShownFailureReporter((report) => {
    reports.push(report);

    return undefined;
  }, testQueryClientNow());

  try {
    fakeActPort({ [ACT_KIND.TASKS_MARK_READ]: () => Promise.resolve(false) });
    root = createRoot(document.body.appendChild(document.createElement("div")));

    await opened(INVITES);

    expect(reports).toHaveLength(1);
    expect(reports[0]?.kind).toBe(FAILURE_KIND.REFUSED);
    expect(reports[0]?.cause).toBe(FAILURE_CONDITION.REFUSED);
  } finally {
    uninstall();
  }
});
