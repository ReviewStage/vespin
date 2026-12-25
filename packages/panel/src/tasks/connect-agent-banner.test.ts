// @vitest-environment jsdom

import { FAILURE_REASON } from "@repo/features/failure-remedy";
import { LIVE_READ } from "@repo/features/live-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { ACT_KIND } from "@repo/host/acts";
import { SETTINGS_SECTION, SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { OpenSettingsProvider } from "../open-settings.js";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { handState, signedInAs } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { inShownWorkspace, SHOWN_WORKSPACE } from "../testing/shown-workspace.js";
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

function drawClaudeBanner(
  workspaceId: string | undefined,
  openSettings: (link: SettingsLink) => void,
): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  act(() =>
    root.render(
      withQueryClient(
        inShownWorkspace(
          createElement(
            OpenSettingsProvider,
            { value: openSettings },
            createElement(ConnectAgentBanner, {
              workspaceId,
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
      ),
    ),
  );

  return host;
}

test("a member with no credential is offered one Connect agent button", () => {
  const host = drawClaudeBanner(undefined, vi.fn());
  const offered = [...host.querySelectorAll("button")].map((button) => button.textContent);

  expect(offered).toEqual(["Connect agent"]);
});

test("the composer uses the agent workspace for provider offers, copying and setup even when Settings shows another workspace", async () => {
  const workspaceId = "ws-manager";
  const openSettings = vi.fn();
  const account = { id: "user-dana", email: "dana@example.com", name: "Dana" };
  const sent: AnyAct[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request);

      return Promise.resolve({
        status: FAKE_ANSWER.DONE,
        value:
          request.kind === ACT_KIND.PROVIDER_KEYS_SAVE
            ? { keys: [], connectedFromSource: [MODEL_PROVIDER.ANTHROPIC] }
            : undefined,
      });
    },
  });

  const otherWorkspaces = [
    { workspaceId: "ws-design", workspaceName: "Design", providers: [MODEL_PROVIDER.GOOGLE] },
    { workspaceId: "ws-stage", workspaceName: "Stage", providers: [MODEL_PROVIDER.ANTHROPIC] },
  ];

  handState(
    {},
    {
      account: signedInAs(account).account,
      [LIVE_READ.PROVIDER_KEYS]: {
        [account.id]: {
          [SHOWN_WORKSPACE]: { rows: { keys: [], otherWorkspaces: otherWorkspaces.slice(0, 1) } },
          [workspaceId]: { rows: { keys: [], otherWorkspaces } },
        },
      },
    },
  );

  const host = drawClaudeBanner(workspaceId, openSettings);
  await vi.waitFor(() => expect(host.textContent).toContain("Your connections from Stage"));

  const buttons = [...host.querySelectorAll("button")];
  const manual = buttons.find((button) => button.textContent === "Connect another provider");
  expect.assert(manual);
  act(() => manual.click());
  expect(openSettings).toHaveBeenCalledWith({
    page: SETTINGS_VIEW.AGENTS,
    section: SETTINGS_SECTION.CLAUDE,
    workspaceId,
  });

  const add = buttons.find((button) => button.textContent === "Add all");

  expect.assert(add);
  act(() => add.click());

  await vi.waitFor(() =>
    expect(sent).toContainEqual({
      kind: ACT_KIND.PROVIDER_KEYS_SAVE,
      payload: {
        workspaceId,
        sourceWorkspaceId: "ws-stage",
        providers: [MODEL_PROVIDER.ANTHROPIC],
      },
    }),
  );
});
