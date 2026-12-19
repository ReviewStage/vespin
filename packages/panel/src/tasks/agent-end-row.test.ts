// @vitest-environment jsdom

import assert from "node:assert/strict";
import { endLineReason } from "@repo/features/agent-continue-model";
import { END_LINE_PRESS, endLineParts, endLinePress } from "@repo/features/agent-end-line";
import {
  AGENT_FAILURE,
  AGENT_STATUS,
  type AgentFailure,
  type HostAsleep,
} from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { type ShownFailureSentry, sendShownFailure } from "@repo/features/shown-failure";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { installShownFailureReporter } from "../failure-report.js";
import { testQueryClientNow } from "../testing/copy-feedback.js";
import { AgentEndRemedy, AgentEndRow, TryAgainPress } from "./agent-end-row.js";

const mounted: Root[] = [];

afterEach(() => {
  act(() => {
    for (const root of mounted.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
});

interface Told {
  readonly issues: unknown[];
  readonly lines: unknown[];
}

function recordingSentry(told: Told): ShownFailureSentry {
  return {
    captureException: (_error, hint) => {
      told.issues.push(hint.captureContext.tags["failure.code"]);

      return "";
    },
    logger: {
      warn: (_message, attributes) => told.lines.push(attributes["failure.code"]),
      error: (_message, attributes) => told.lines.push(attributes["failure.code"]),
    },
    getActiveSpan: () => undefined,
    getCurrentScope: () => ({
      getPropagationContext: () => ({ traceId: "0af7651916cd43dd8448eb211c80319c" }),
    }),
  };
}

function mountFailedTurn(failure: AgentFailure): HTMLElement {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  mounted.push(root);

  act(() =>
    root.render(
      createElement(AgentEndRow, {
        ended: { words: "Failed", failed: true, failure },
        endReason: undefined,
        keyProvider: undefined,
        about: { agentId: "agent-fixture", turnId: `turn-${failure}` },
        press: null,
      }),
    ),
  );

  return container;
}

test("a turn the sweep failed and reported opens no second issue, but keeps its details to copy", () => {
  const swept = [
    AGENT_FAILURE.ABANDONED,
    AGENT_FAILURE.RUNNER_LOST,
    AGENT_FAILURE.NO_PROGRESS,
    AGENT_FAILURE.LINE_UNTAKEN,
    AGENT_FAILURE.PLAN_LIMIT,
    AGENT_FAILURE.DISK_FULL,
  ];

  const told: Told = { issues: [], lines: [] };

  const uninstall = installShownFailureReporter(
    (report) => sendShownFailure(recordingSentry(told), report),
    testQueryClientNow(),
  );

  try {
    const containers = [...swept, AGENT_FAILURE.MODEL].map(mountFailedTurn);

    for (const container of containers) {
      assert.ok(container.querySelector("button"), "the failed line offers its details to copy");
    }
  } finally {
    uninstall();
  }

  assert.deepEqual(told.lines, [...swept, AGENT_FAILURE.MODEL]);
  assert.deepEqual(told.issues, [AGENT_FAILURE.MODEL]);
});

test("a turn the model provider's safeguards refused is logged, never an issue", () => {
  const told: Told = { issues: [], lines: [] };

  const uninstall = installShownFailureReporter(
    (report) => sendShownFailure(recordingSentry(told), report),
    testQueryClientNow(),
  );

  try {
    mountFailedTurn(AGENT_FAILURE.REFUSAL);
  } finally {
    uninstall();
  }

  assert.deepEqual(told.lines, [AGENT_FAILURE.REFUSAL]);
  assert.deepEqual(told.issues, []);
});

function mountSandboxFailure(hostAsleep: HostAsleep | undefined): HTMLElement {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  mounted.push(root);

  const failure = AGENT_FAILURE.SANDBOX;

  const ended = endLineParts(
    AGENT_STATUS.FAILED,
    failure,
    undefined,
    false,
    undefined,
    undefined,
    hostAsleep,
  );

  assert.ok(ended);

  const press = endLinePress({
    status: AGENT_STATUS.FAILED,
    endReason: endLineReason(failure),
    failure,
    continued: false,
    boxClosed: false,
  });

  act(() =>
    root.render(
      createElement(AgentEndRow, {
        ended,
        endReason: endLineReason(failure),
        keyProvider: undefined,
        about: { agentId: "agent-fixture", turnId: "turn-fixture" },
        press:
          press === END_LINE_PRESS.TRY_AGAIN
            ? createElement(TryAgainPress, { onPress: () => Promise.resolve(true) })
            : null,
      }),
    ),
  );

  return container;
}

test.each([
  [
    "a host VM agent whose Mac is offline",
    { host: "Studio Mac" },
    "Run stopped: Studio Mac is asleep or offline.",
  ],
  ["a cloud agent whose sandbox failed", undefined, "Run stopped: the sandbox or checkout failed."],
] as const)("%s ends on its failure line with Try again", (_, hostAsleep, words) => {
  const container = mountSandboxFailure(hostAsleep);
  const buttons = [...container.querySelectorAll("button")].map((button) => button.textContent);

  assert.ok(container.textContent?.includes(words), container.textContent ?? "");
  assert.ok(buttons.includes("Try again"), buttons.join(", "));
});

test("a refused key docks its Connect press above the box, and the transcript row offers none", () => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  mounted.push(root);

  const failure = AGENT_FAILURE.PROVIDER_KEY;
  const ended = endLineParts(AGENT_STATUS.FAILED, failure);

  assert.ok(ended);

  const shared = {
    ended,
    endReason: endLineReason(failure),
    keyProvider: MODEL_PROVIDER.ANTHROPIC,
  };

  act(() =>
    root.render(
      createElement(
        "div",
        null,
        createElement(
          "section",
          { "data-row": "" },
          createElement(AgentEndRow, {
            ...shared,
            about: { agentId: "agent-fixture", turnId: "turn-fixture" },
            press: null,
          }),
        ),
        createElement(
          "section",
          { "data-strip": "" },
          createElement(AgentEndRemedy, { ...shared, onOpenApiKeys: () => {} }),
        ),
      ),
    ),
  );

  const presses = (selector: string) =>
    [...(container.querySelector(selector)?.querySelectorAll("button") ?? [])].map(
      (button) => button.textContent,
    );

  expect(container.querySelector("[data-row]")?.textContent).toContain(
    "Run stopped: your API key was refused or cannot be read.",
  );
  expect(presses("[data-row]")).not.toContain("Connect Claude");
  expect(container.querySelector("[data-strip]")?.textContent).toContain(
    "Your API key was refused or cannot be read.",
  );
  expect(presses("[data-strip]")).toContain("Connect Claude");
});
