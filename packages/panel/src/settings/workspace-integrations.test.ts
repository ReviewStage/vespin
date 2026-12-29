// @vitest-environment jsdom

import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { WORKSPACE_ROLE, type Workspace, type WorkspaceRole } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { WorkspaceConnectionGroup } from "./workspace-integrations.js";

const WORKSPACE_ID = "workspace-acme";

type Service = typeof INTEGRATION_PROVIDER.SENTRY | typeof INTEGRATION_PROVIDER.LINEAR;

function mountPage(service: Service, role: WorkspaceRole): HTMLElement {
  const workspace: Workspace = { id: WORKSPACE_ID, name: "Acme", role, github: null };

  handState(
    {},
    {
      [LIVE_READ.WORKSPACE_INTEGRATIONS]: {
        [WORKSPACE_ID]: {
          rows: {
            slack: { configured: false },
            sentry: {
              configured: true,
              installations: [{ installationId: "sentry-acme", account: "acme-errors" }],
            },
            linear: {
              configured: true,
              organizations: [{ organizationId: "linear-acme", name: "Acme issues" }],
            },
          },
        },
      },
    },
  );

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  onTestFinished(() => {
    act(() => root.unmount());
    container.remove();
  });
  act(() =>
    root.render(
      withQueryClient(createElement(WorkspaceConnectionGroup, { workspace, provider: service })),
    ),
  );

  return container;
}

async function press(selector: string, words: string): Promise<void> {
  const found = await vi.waitFor(
    () =>
      [...document.querySelectorAll<HTMLElement>(selector)].find(
        (each) => each.textContent === words,
      ) ?? expect.fail(`No ${selector} says ${words}.`),
  );

  await act(async () => found.click());
}

test.each([
  {
    service: INTEGRATION_PROVIDER.SENTRY,
    kind: ACT_KIND.WORKSPACE_SENTRY_DISCONNECT,
    verb: "Disconnect Sentry",
    sent: { workspaceId: WORKSPACE_ID, installationId: "sentry-acme" },
  },
  {
    service: INTEGRATION_PROVIDER.LINEAR,
    kind: ACT_KIND.WORKSPACE_LINEAR_DISCONNECT,
    verb: "Disconnect Linear",
    sent: { workspaceId: WORKSPACE_ID, organizationId: "linear-acme" },
  },
])(
  "$service disconnects from its row's menu once confirmed",
  async ({ service, kind, verb, sent }) => {
    const disconnect = vi.fn(() => Promise.resolve());
    fakeActPort({ ...fakeActPortCalls(), [kind]: disconnect });
    const container = mountPage(service, WORKSPACE_ROLE.ADMIN);

    const more = await vi.waitFor(
      () =>
        container.querySelector<HTMLElement>('button[aria-haspopup="menu"]') ??
        expect.fail("No menu on the row."),
    );

    expect(container.textContent).not.toContain("Disconnect");
    await act(async () => more.click());
    await press('[role="menuitem"]', "Disconnect");
    expect(disconnect).not.toHaveBeenCalled();

    await press("button", verb);
    await vi.waitFor(() => expect(disconnect).toHaveBeenCalledOnce());
    expect(disconnect).toHaveBeenCalledWith(sent, undefined);
  },
);

test("a member who does not manage the workspace gets no menu on its connections", async () => {
  const container = mountPage(INTEGRATION_PROVIDER.SENTRY, WORKSPACE_ROLE.MEMBER);

  await vi.waitFor(() => expect(container.textContent).toContain("acme-errors"));
  expect(container.querySelector("button")).toBeNull();
});
