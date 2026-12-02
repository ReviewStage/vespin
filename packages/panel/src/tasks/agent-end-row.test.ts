// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_FAILURE, type AgentFailure } from "@repo/features/agent-wire";
import { type ShownFailureSentry, sendShownFailure } from "@repo/features/shown-failure";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { installShownFailureReporter } from "../failure-report.js";
import { testQueryClientNow } from "../testing/copy-feedback.js";
import { AgentEndRow } from "./agent-end-row.js";

/**
 * agent-end-row.test.ts -- a failed turn's line reports its failure to
 * Sentry as it is first shown, through a recording SDK: a failure the
 * service's sweep settled and reported itself is logged but opens no second
 * issue, and still offers its details to copy, while any other turn failure
 * opens one. Synthetic throughout.
 */

/** Every root a test mounted, unmounted after it. */
const mounted: Root[] = [];

afterEach(() => {
  act(() => {
    for (const root of mounted.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
});

/** What a recording SDK was told: the code of each issue opened, and of each log line. */
interface Told {
  readonly issues: unknown[];
  readonly lines: unknown[];
}

/** A Sentry SDK that records what it is told, the issue's code read from its tags. */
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

/** A turn's failed line for `failure`, on a turn of its own, drawn in a root of its own. */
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
        onOpenApiKeys: undefined,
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
