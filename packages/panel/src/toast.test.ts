// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  FAILURE_SURFACE,
  type ShownFailureSentry,
  sendShownFailure,
} from "@repo/features/shown-failure";
import type { TaskSummary } from "@repo/features/task-wire";
import type { TasksPinParams } from "@repo/features/tasks-view";
import { STATUS_TONE } from "@repo/ui";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { installShownFailureReporter } from "./failure-report.js";
import { testQueryClientNow, withQueryClient } from "./testing/copy-feedback.js";
import { listedTaskRows } from "./testing/history-rows.js";
import { standingToastWords } from "./testing/toast.js";
import { ToastHost, type ToastNotice, useToast, useToastsOwner } from "./toast.js";
import { forgetUndo, type PressedRows, pressRows, ROW_WRITE } from "./undo-stack.js";

/**
 * toast.test.ts -- the window's toasts as the window shows them: a toast
 * with an action is dismissed by its × or Escape; work under way settles
 * into its own card in place, a refusal said as an alert; an act's Undo
 * toast takes the act back and stands for the Undo hold, a row write's
 * taken back once, as ⌘Z's entry, which the key then finds gone, and
 * leaving once its entry is pushed off the undo list; another account
 * signing in sends the last one's toasts away; and a failure toast reports
 * what failed to Sentry, which a recording SDK stands in for, and copies
 * the details of that report, but is not shown where the connection already
 * says why. Synthetic throughout.
 */

let root: Root | undefined;
let show: ((notice: ToastNotice) => void) | undefined;

afterEach(() => {
  forgetUndo();
  vi.useRealTimers();
  act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

/** The trace a recording SDK says a report went in. */
const TRACE_FIXTURE = "0af7651916cd43dd8448eb211c80319c";

/** What a recording SDK answers of the trace standing: the scope's, with no span. */
const TRACED: Pick<ShownFailureSentry, "getActiveSpan" | "getCurrentScope"> = {
  getActiveSpan: () => undefined,
  getCurrentScope: () => ({ getPropagationContext: () => ({ traceId: TRACE_FIXTURE }) }),
};

/** An agent's Stop that we never heard back on, the fetch beneath it naming a credential. */
function unheardStop(): ToastNotice {
  // A credential in the cause's code as well as its message, since a code is sent as a tag and grouped by.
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

/** A message the service refused as too long. */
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

/** Hands the test the window's way of showing a toast, the account signed in held as the window's root holds it. */
function Shower({ account }: { account: string | undefined }): null {
  useToastsOwner(account);
  show = useToast();

  return null;
}

/** The toasts, mounted as the window's root mounts them, with the account signed in; signs another in on each call after. */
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

/** A toast that stands until it is dismissed, as an agent's end does. */
function persisting(words: string): ToastNotice {
  return {
    words,
    tone: STATUS_TONE.COMPLETE,
    action: { label: "View", onPress: () => undefined },
    persists: true,
  };
}

/** What each toast standing says, oldest first, as the stack shows them up the window from its newest at the bottom. */
function standing(): string[] {
  return standingToastWords();
}

/** The task a pin is pressed on. */
const PINNED_TASK = {
  id: "3f2c8a51-6d0e-4b7a-9c14-2e5f7a9b0d36",
  workspaceId: "workspace-personal",
  name: "Teammate invitations",
  createdAt: 1,
  updatedAt: 2,
  repository: null,
} as const;

/** A pin of the task pressed as its menu presses it and drawn as the host draws it once kept, each undo it is sent kept in `sent`. */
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

  // A window whose document is not read yet says it is online and its account unread.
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
  // Sentry reads the causes beneath an issue's error too, so they go redacted, their frames among them.
  const beneath = issue?.error.cause;
  assert.ok(beneath instanceof Error);
  assert.equal(beneath.name, "TypeError");
  assert.equal(beneath.message, "fetch failed with [redacted]");
  assert.ok(!beneath.stack?.includes("fixture-secret"));
});

test("another account signing in sends the last one's toasts away", () => {
  const signIn = mount("ada");
  act(() => show?.(persisting("Retry the webhook finished")));
  act(() => show?.(pinPressed().keep("Task pinned") ?? assert.fail("the pin's toast")));

  signIn("grace");

  assert.deepEqual(standing(), []);
});
