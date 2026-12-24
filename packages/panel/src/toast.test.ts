// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ORPCError } from "@orpc/client";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  FAILURE_KIND,
  FAILURE_SURFACE,
  type ShownFailureReport,
  type ShownFailureSentry,
  sendShownFailure,
} from "@repo/features/shown-failure";
import type { TaskSummary } from "@repo/features/task-wire";
import type { TasksPinParams } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { ACT_ERROR } from "@repo/host/contract";
import { STATUS_TONE } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { pressMutation } from "./act-mutations.js";
import { installShownFailureReporter } from "./failure-report.js";
import { useRunActionPress } from "./tasks/run-actions-button.js";
import { fakeActPort } from "./testing/app-bridge.js";
import { settledWrites, testQueryClientNow, withQueryClient } from "./testing/copy-feedback.js";
import { listedTaskRows } from "./testing/history-rows.js";
import { standingToastWords } from "./testing/toast.js";
import {
  divertDangerToasts,
  type ToastNotice,
  useToast,
  useToastsOwner,
  useWorkingToast,
} from "./toast.js";
import { ToastHost } from "./toast-host.js";
import { forgetUndo, type PressedRows, pressRows, ROW_WRITE } from "./undo-stack.js";

let root: Root | undefined;
let show: ((notice: ToastNotice) => void) | undefined;
let work: ((words: string) => (notice: ToastNotice) => void) | undefined;

afterEach(() => {
  forgetUndo();
  vi.useRealTimers();
  act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const TRACE_FIXTURE = "0af7651916cd43dd8448eb211c80319c";

const TRACED: Pick<ShownFailureSentry, "getActiveSpan" | "getCurrentScope"> = {
  getActiveSpan: () => undefined,
  getCurrentScope: () => ({ getPropagationContext: () => ({ traceId: TRACE_FIXTURE }) }),
};

function unheardStop(): ToastNotice {
  const unreached = Object.assign(new TypeError("fetch failed with token=fixture-secret"), {
    status: 503,
    code: "sk-fixturecode01",
  });

  return {
    words: "The agent could not be stopped.",
    tone: STATUS_TONE.DANGER,
    failure: {
      surface: FAILURE_SURFACE.AGENT_STOP,
      cause: new Error("No answer came back.", { cause: unreached }),
      about: { agentId: "agent-fixture" },
    },
  };
}

function refusedStart(): ToastNotice {
  return {
    words: "Messages are limited to 20,000 characters.",
    tone: STATUS_TONE.DANGER,
    failure: {
      surface: FAILURE_SURFACE.AGENT_START,
      cause: { status: "rejected", reason: "Messages are limited to 20,000 characters." },
      about: { agentId: "agent-fixture" },
    },
  };
}

function Shower({ account }: { account: string | undefined }): null {
  useToastsOwner(account);
  show = useToast();
  work = useWorkingToast();

  return null;
}

function mount(account?: string): (next: string) => void {
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);

  const render = (signedIn: string | undefined) =>
    act(() =>
      root?.render(
        withQueryClient(
          createElement(
            Fragment,
            null,
            createElement(Shower, { account: signedIn }),
            createElement(ToastHost),
          ),
        ),
      ),
    );

  render(account);

  return render;
}

function persisting(words: string): ToastNotice {
  return {
    words,
    tone: STATUS_TONE.COMPLETE,
    action: { label: "View", onPress: () => undefined },
    persists: true,
  };
}

function standing(): string[] {
  return standingToastWords();
}

const PINNED_TASK = {
  id: "3f2c8a51-6d0e-4b7a-9c14-2e5f7a9b0d36",
  workspaceId: "workspace-personal",
  name: "Teammate invitations",
  createdAt: 1,
  updatedAt: 2,
  repository: null,
} as const;

function pinPressed(sent: TasksPinParams[] = []): PressedRows {
  let drawn: readonly TaskSummary[] = [PINNED_TASK];

  const sendPin = (payload: TasksPinParams) => {
    sent.push(payload);

    return Promise.resolve(true);
  };

  const pressed = pressRows(
    ROW_WRITE.TASK_PIN,
    { rows: () => listedTaskRows(drawn), send: sendPin },
    [{ id: PINNED_TASK.id, after: { pinned: true, position: null } }],
  );

  drawn = [{ ...PINNED_TASK, pinnedAt: 3 }];

  return pressed;
}

test("a failure toast reports what failed: an unexpected one as an error line and an issue grouped by where and what, credentials redacted, and a refusal as a warning line alone", () => {
  mount();
  const issues: { error: Error; hint: unknown }[] = [];
  const lines: { level: string; message: string; attributes: unknown }[] = [];

  const recording: ShownFailureSentry = {
    captureException: (error, hint) => {
      issues.push({ error, hint });

      return "";
    },
    logger: {
      warn: (message, attributes) => lines.push({ level: "warn", message, attributes }),
      error: (message, attributes) => lines.push({ level: "error", message, attributes }),
    },
    ...TRACED,
  };

  const uninstall = installShownFailureReporter(
    (report) => sendShownFailure(recording, report),
    testQueryClientNow(),
  );

  act(() => show?.(unheardStop()));
  act(() => show?.(refusedStart()));
  uninstall();

  const unexpected = {
    "failure.surface": "agent.stop",
    "failure.kind": "unexpected",
    "failure.code": "[redacted]",
    "error.name": "Error",
    "error.message": "No answer came back.",
    "error.root.name": "TypeError",
    "error.root.code": "[redacted]",
    "error.root.status": 503,
    "error.root.message": "fetch failed with [redacted]",
    "agent.id": "agent-fixture",
    "app.online": true,
    "app.account": "unread",
  };

  assert.deepEqual(lines, [
    {
      level: "error",
      message: "A failure was shown on agent.stop: [redacted]",
      attributes: unexpected,
    },
    {
      level: "warn",
      message: "A failure was shown on agent.start: rejected",
      attributes: {
        "failure.surface": "agent.start",
        "failure.kind": "refused",
        "failure.code": "rejected",
        "error.code": "rejected",
        "error.message": "Messages are limited to 20,000 characters.",
        "agent.id": "agent-fixture",
        "app.online": true,
        "app.account": "unread",
      },
    },
  ]);
  assert.equal(issues.length, 1, "the refusal opens no issue");
  const [issue] = issues;
  assert.deepEqual(issue?.hint, {
    mechanism: { type: "auto.vespin.shown_failure", handled: true },
    captureContext: {
      level: "error",
      fingerprint: ["shown-failure", "agent.stop", "[redacted]"],
      tags: {
        "failure.surface": "agent.stop",
        "failure.code": "[redacted]",
        "agent.id": "agent-fixture",
      },
      contexts: { shown_failure: unexpected },
    },
  });
  assert.equal(issue?.error.message, "No answer came back.");
  const beneath = issue?.error.cause;
  assert.ok(beneath instanceof Error);
  assert.equal(beneath.name, "TypeError");
  assert.equal(beneath.message, "fetch failed with [redacted]");
  assert.ok(!beneath.stack?.includes("fixture-secret"));
});

test("a diverted failure toast goes to the divert instead of the screen, and draws again once the divert is withdrawn", () => {
  mount();
  let divertedTo = false;

  const withdraw = divertDangerToasts(() => {
    divertedTo = true;
  });

  act(() => show?.(unheardStop()));
  act(() => show?.(persisting("Retry the webhook finished")));

  expect(divertedTo).toBe(true);
  expect(standing()).toEqual(["Retry the webhook finished"]);

  withdraw();
  act(() => show?.(unheardStop()));

  expect(standing()).toContain("The agent could not be stopped.");
});

test("another account signing in sends the last one's toasts away", () => {
  const signIn = mount("ada");
  act(() => show?.(persisting("Retry the webhook finished")));
  act(() => show?.(pinPressed().keep("Task pinned") ?? assert.fail("the pin's toast")));

  signIn("grace");

  assert.deepEqual(standing(), []);
});

test("only the front toast can be reached, and dismissing it brings the next one forward", () => {
  mount();
  const dismissed: string[] = [];

  for (const words of ["Retry the webhook finished", "Update ready"]) {
    act(() => show?.({ ...persisting(words), onDismiss: () => dismissed.push(words) }));
  }

  const reachable = () =>
    [...document.querySelectorAll<HTMLButtonElement>('button[aria-label="Dismiss"]')].filter(
      (button) => button.closest("[inert]") === null,
    );

  for (const words of ["Update ready", "Retry the webhook finished"]) {
    const [front, ...others] = reachable();
    assert.deepEqual(others, []);
    act(() => front?.click());
    assert.equal(dismissed.at(-1), words);
  }

  assert.deepEqual(standing(), []);
});

test("a working toast that settles with a chip keeps the focus it held", () => {
  mount();
  let settle: ((notice: ToastNotice) => void) | undefined;
  act(() => {
    settle = work?.("Opening the task");
  });

  const dismiss = document.querySelector<HTMLButtonElement>(".ui-ns__close");
  assert.ok(dismiss);
  act(() => dismiss.focus());

  act(() =>
    settle?.({
      words: "Opened",
      tone: STATUS_TONE.COMPLETE,
      chip: { glyph: null, label: "Teammate invitations" },
    }),
  );

  assert.deepEqual(standing(), ["Opened Teammate invitations"]);
  assert.equal(document.activeElement, dismiss);
});

test("a refused run-action or stop-action act is reported as a refusal, not an unexpected error", async () => {
  const reports: ShownFailureReport[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_RUN_ACTION]: () =>
      Promise.reject(new ORPCError(ACT_ERROR.REFUSED, { message: "Refused" })),
    [ACT_KIND.AGENTS_RUN_ACTION_STOP]: () =>
      Promise.reject(new ORPCError(ACT_ERROR.REFUSED, { message: "Refused" })),
  });

  const uninstall = installShownFailureReporter((report) => {
    reports.push(report);

    return undefined;
  }, testQueryClientNow());

  let press: ReturnType<typeof useRunActionPress> | undefined;

  function Runner(): null {
    press = useRunActionPress("agent-fixture", false);

    return null;
  }

  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  act(() => root?.render(withQueryClient(createElement(Runner))));

  act(() => press?.run({ id: "action-1" }));
  await settledWrites();
  act(() => press?.stop({ id: "action-1" }));
  await settledWrites();
  uninstall();

  expect(reports.map((report) => ({ act: report.act, kind: report.kind }))).toEqual([
    { act: ACT_KIND.AGENTS_RUN_ACTION, kind: FAILURE_KIND.REFUSED },
    { act: ACT_KIND.AGENTS_RUN_ACTION_STOP, kind: FAILURE_KIND.REFUSED },
  ]);
});

test("a pressed act that answers a failure ends in one toast that carries its cause", async () => {
  const signIn = mount("ada");
  signIn("grace");
  const reports: ShownFailureReport[] = [];
  const answer = { failure: AGENT_CALL_FAILURE.NOT_FOUND };
  fakeActPort({ [ACT_KIND.AGENTS_BOOT]: () => Promise.resolve(answer) });

  const uninstall = installShownFailureReporter((report) => {
    reports.push(report);

    return undefined;
  }, testQueryClientNow());

  let boot: ((agent: { agentId: string }) => void) | undefined;

  function Booter(): null {
    boot = useMutation(
      pressMutation(ACT_KIND.AGENTS_BOOT, { words: ({ failure }) => `Not started: ${failure}` }),
    ).mutate;

    return null;
  }

  const booter = createRoot(document.createElement("div"));
  act(() => booter.render(withQueryClient(createElement(Booter))));
  act(() => boot?.({ agentId: "agent-fixture" }));
  await settledWrites();
  uninstall();
  act(() => booter.unmount());

  expect(standing()).toEqual([`Not started: ${answer.failure}`]);
  expect(reports).toMatchObject([
    {
      surface: FAILURE_SURFACE.ACT,
      act: ACT_KIND.AGENTS_BOOT,
      kind: FAILURE_KIND.REFUSED,
      cause: answer,
      about: { agentId: "agent-fixture" },
    },
  ]);
});
