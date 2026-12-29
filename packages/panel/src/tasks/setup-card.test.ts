// @vitest-environment jsdom

import { AGENT_PART } from "@repo/features/agent-parts";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { SETUP_RESULT } from "@repo/features/tool-call-model";
import { WORKSPACE_SETUP_KEY } from "@repo/features/workspace-setup-wire";
import { SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import { TOOL_PART_STATE } from "@repo/wire/ui-messages";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { OpenSettingsProvider } from "../open-settings.js";
import { fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { SetupResultCards } from "./setup-card.js";

test.each([
  [WORKSPACE_SETUP_KEY.SENTRY_DISCONNECT, INTEGRATION_PROVIDER.SENTRY],
  [WORKSPACE_SETUP_KEY.REPOSITORY_PIN, INTEGRATION_PROVIDER.GITHUB],
  [WORKSPACE_SETUP_KEY.APP_REPOSITORY, INTEGRATION_PROVIDER.GITHUB],
  [WORKSPACE_SETUP_KEY.TOKEN_REPOSITORY, INTEGRATION_PROVIDER.GITHUB],
])("a %s card's Settings button opens the %s page", (key, sub) => {
  const opened: SettingsLink[] = [];
  handState({});
  fakeActPort(fakeActPortCalls());

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  onTestFinished(() => act(() => root.unmount()));

  const part = {
    kind: AGENT_PART.TOOL,
    callId: "call",
    tool: "settings",
    state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
    input: {},
    output: {
      setup: {
        kind: SETUP_RESULT.DONE,
        key,
        title: "acme/storefront",
        change: { from: "before", to: "after" },
      },
    },
    errorText: undefined,
  };

  act(() =>
    root.render(
      withQueryClient(
        createElement(
          OpenSettingsProvider,
          { value: (link: SettingsLink) => opened.push(link) },
          createElement(SetupResultCards, { parts: [part] }),
        ),
      ),
    ),
  );
  act(() => container.querySelector("button")?.click());

  expect(opened).toEqual([{ page: SETTINGS_VIEW.CONNECTED_ACCOUNTS, sub }]);
});
