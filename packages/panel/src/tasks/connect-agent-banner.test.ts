// @vitest-environment jsdom

import { FAILURE_REASON } from "@repo/features/failure-remedy";
import { LIVE_READ } from "@repo/features/live-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { handState, signedInAs } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { inShown, inShownWorkspace, SHOWN_WORKSPACE } from "../testing/shown-workspace.js";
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

function drawClaudeBanner(): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  act(() =>
    root.render(
      withQueryClient(
        inShownWorkspace(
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
    ),
  );

  return host;
}

test("a member with no credential is offered one Connect agent button", () => {
  const host = drawClaudeBanner();
  const offered = [...host.querySelectorAll("button")].map((button) => button.textContent);

  expect(offered).toEqual(["Connect agent"]);
});

test("Add all copies from a workspace with the selected model's provider even when another workspace comes first", async () => {
  const account = { id: "user-dana", email: "dana@example.com", name: "Dana" };
  const sent: AnyAct[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request);

      return Promise.resolve({
        status: FAKE_ANSWER.DONE,
        value:
          request.kind === ACT_KIND.PROVIDER_KEYS_COPY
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
      [LIVE_READ.PROVIDER_KEYS]: { [account.id]: inShown({ rows: { keys: [], otherWorkspaces } }) },
    },
  );

  const host = drawClaudeBanner();
  await vi.waitFor(() => expect(host.textContent).toContain("Your connections from Stage"));

  const add = [...host.querySelectorAll("button")].find(
    (button) => button.textContent === "Add all",
  );

  expect.assert(add);
  act(() => add.click());

  await vi.waitFor(() =>
    expect(sent).toContainEqual({
      kind: ACT_KIND.PROVIDER_KEYS_COPY,
      payload: { workspaceId: SHOWN_WORKSPACE, sourceWorkspaceId: "ws-stage" },
    }),
  );
});
