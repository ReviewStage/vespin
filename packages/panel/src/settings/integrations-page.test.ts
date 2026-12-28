// @vitest-environment jsdom

import {
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  type IntegrationStatus,
} from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { WORKSPACE_READ_FAILED } from "@repo/features/workspace-settings-words";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { handState, holdIntegrations } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { IntegrationsSection } from "./integrations-page.js";

const WORKSPACE_ID = "workspace-acme";

function offeredWithoutSlack(): Record<IntegrationProvider, IntegrationStatus> {
  // SAFETY: every provider on the list is given a status, which is the whole of the record.
  return Object.fromEntries(
    INTEGRATION_PROVIDER_LIST.map((provider) => [
      provider,
      provider === INTEGRATION_PROVIDER.SLACK
        ? INTEGRATION_STATUS.UNAVAILABLE
        : INTEGRATION_STATUS.DISCONNECTED,
    ]),
  ) as Record<IntegrationProvider, IntegrationStatus>;
}

test("a member not offered the Slack integration still links their account to the workspace's Slack", async () => {
  const connect = vi.fn(() => Promise.resolve(undefined));

  handState(
    {},
    {
      [LIVE_READ.WORKSPACE_INTEGRATIONS]: {
        [WORKSPACE_ID]: {
          rows: {
            linear: { configured: false, organizations: [] },
            slack: { configured: true, team: { id: "T0ACME", name: "Acme Slack" } },
            sentry: { configured: false, installations: [] },
          },
        },
      },
    },
  );
  holdIntegrations(() => ({ rows: { integrations: offeredWithoutSlack() } }));
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.SLACK_MEMBER_TOKEN_READ]: () => Promise.resolve({ connected: false }),
    [ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT]: connect,
    [ACT_KIND.CUSTOM_MCP_SERVERS_READ]: () => Promise.resolve({ servers: [] }),
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  act(() => root.render(withQueryClient(createElement(IntegrationsSection, { signedIn: true }))));

  const button = await vi.waitFor(() => {
    const section = [...container.querySelectorAll("section")].find((each) =>
      each.textContent?.includes("Acme Slack"),
    );

    const found = section?.querySelector("button");
    expect(found?.textContent).toContain("Connect");

    return found;
  });

  await act(async () => button?.click());

  expect(connect).toHaveBeenCalledOnce();
  act(() => root.unmount());
});

test("a workspace's connected Slack, found by its heading, opens its setup from Integrations", async () => {
  const openWorkspaceSlack = vi.fn();

  handState(
    {},
    {
      [LIVE_READ.WORKSPACE_INTEGRATIONS]: {
        [WORKSPACE_ID]: {
          rows: {
            linear: { configured: false, organizations: [] },
            slack: { configured: true, team: { id: "T0ACME", name: "Acme Slack" } },
            sentry: { configured: false, installations: [] },
          },
        },
      },
    },
  );
  holdIntegrations(() => ({ rows: { integrations: offeredWithoutSlack() } }));
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.SLACK_MEMBER_TOKEN_READ]: () => Promise.resolve({ connected: false }),
    [ACT_KIND.CUSTOM_MCP_SERVERS_READ]: () => Promise.resolve({ servers: [] }),
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  act(() =>
    root.render(
      withQueryClient(
        createElement(IntegrationsSection, {
          signedIn: true,
          filter: { query: "workspace slack", onQueryChange: () => undefined },
          workspace: { id: WORKSPACE_ID, name: "Acme", role: WORKSPACE_ROLE.MEMBER, github: null },
          onOpenWorkspaceSlack: openWorkspaceSlack,
        }),
      ),
    ),
  );

  const row = await vi.waitFor(() => {
    const section = [...container.querySelectorAll("section")].find((each) =>
      each.textContent?.includes("Workspace Slack"),
    );

    const found = section?.querySelector("button");
    expect(found).toBeTruthy();

    return found;
  });

  await act(async () => row?.click());

  expect(openWorkspaceSlack).toHaveBeenCalledOnce();
  act(() => root.unmount());
});

test("a failed read of the workspace's Slack says so on Integrations", async () => {
  handState({}, { [LIVE_READ.WORKSPACE_INTEGRATIONS]: { [WORKSPACE_ID]: { failed: true } } });
  holdIntegrations(() => ({ rows: { integrations: offeredWithoutSlack() } }));
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.CUSTOM_MCP_SERVERS_READ]: () => Promise.resolve({ servers: [] }),
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  act(() =>
    root.render(
      withQueryClient(
        createElement(IntegrationsSection, {
          signedIn: true,
          workspace: { id: WORKSPACE_ID, name: "Acme", role: WORKSPACE_ROLE.MEMBER, github: null },
        }),
      ),
    ),
  );

  await vi.waitFor(() => expect(container.textContent).toContain(WORKSPACE_READ_FAILED.SLACK_BOT));
  act(() => root.unmount());
});

test("an account's name beside its sign-in status stays out of session replay", async () => {
  const provider = INTEGRATION_PROVIDER.NOTION;
  handState({});
  holdIntegrations(() => ({
    rows: {
      integrations: { ...offeredWithoutSlack(), [provider]: INTEGRATION_STATUS.CONNECTED },
      accounts: [
        { provider, connection: provider, label: "Relay", status: INTEGRATION_STATUS.CONNECTED },
        {
          provider,
          connection: `${provider}-2`,
          label: "Personal",
          status: INTEGRATION_STATUS.PENDING,
        },
      ],
    },
  }));
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.CUSTOM_MCP_SERVERS_READ]: () => Promise.resolve({ servers: [] }),
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  act(() => root.render(withQueryClient(createElement(IntegrationsSection, { signedIn: true }))));

  await vi.waitFor(() => expect(container.textContent).toContain("Personal: "));

  for (const masked of container.querySelectorAll(`.${REPLAY_PRIVATE}`)) masked.remove();

  expect(container.textContent).toContain("Notion");
  expect(container.textContent).not.toContain("Personal");
  act(() => root.unmount());
});
