// @vitest-environment jsdom

import assert from "node:assert/strict";
import { FAILURE_REASON } from "@repo/features/failure-remedy";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { ConnectAgentBanner } from "./connect-agent-banner.js";

const roots: Root[] = [];

beforeEach(() => {
  fakeAppPlatform(QUIET_PANEL);
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

test("a member with no credential is offered one Connect agent button, not a button per provider", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  act(() =>
    root.render(
      withQueryClient(
        createElement(ConnectAgentBanner, {
          models: [
            {
              id: "anthropic/claude-opus-5.5",
              name: "Claude Opus 5.5",
              provider: MODEL_PROVIDER.ANTHROPIC,
              efforts: ["medium"],
              credentialMissing: true,
            },
          ],
          unpaid: {
            reason: FAILURE_REASON.CONNECT_AGENTS,
            text: "Connect Claude in Settings to start an agent.",
            provider: MODEL_PROVIDER.ANTHROPIC,
          },
        }),
      ),
    ),
  );

  const offered = [...host.querySelectorAll("button")].map((button) => button.textContent).sort();

  assert.deepEqual(offered, ["Connect agent"]);
});
