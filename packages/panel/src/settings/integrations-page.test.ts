// @vitest-environment jsdom

import {
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  type IntegrationStatus,
} from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { SettingsPageColumn } from "@repo/ui";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { handHostReads, handState, holdIntegrations } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { IntegrationProviderPage } from "./integration-provider-page.js";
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

function workspaceNamed(id: string, name: string): Workspace {
  return { id, name, role: WORKSPACE_ROLE.OWNER, github: null };
}

test("a workspace told of Discord draws a read-only row for it, and no other workspace does", async () => {
  const flagged = workspaceNamed(WORKSPACE_ID, "Acme");
  const unflagged = workspaceNamed("workspace-listed", "Other");

  const rows = {
    linear: { configured: false, organizations: [] },
    slack: { configured: false },
    sentry: { configured: false, installations: [] },
  };

  handState(
    {},
    {
      [LIVE_READ.WORKSPACE_INTEGRATIONS]: {
        [flagged.id]: { rows: { ...rows, discordConnected: true } },
        [unflagged.id]: { rows },
      },
    },
  );
  holdIntegrations(() => ({ rows: { integrations: offeredWithoutSlack() } }));
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.CUSTOM_MCP_SERVERS_READ]: () => Promise.resolve({ servers: [] }),
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);

  const draw = (workspace: Workspace) =>
    act(() =>
      root.render(
        withQueryClient(createElement(IntegrationsSection, { signedIn: true, workspace })),
      ),
    );

  draw(flagged);
  await vi.waitFor(() => expect(container.textContent).toContain("Discord"));

  const section = [...container.querySelectorAll("section")].find((each) =>
    each.textContent?.includes("Discord"),
  );

  expect(section?.textContent).toMatch(/^Connected/);
  expect(section?.textContent).toContain("managers can read public channels and threads");
  expect(section?.querySelector("button")).toBeNull();

  draw(unflagged);
  await vi.waitFor(() => expect(container.textContent).toContain("Notion"));
  expect(container.textContent).not.toContain("Discord");
  act(() => root.unmount());
});

test("Discord arriving on an open page leaves the rows beside it standing", async () => {
  const provider = INTEGRATION_PROVIDER.NOTION;
  const workspace = workspaceNamed(WORKSPACE_ID, "Acme");
  handState({});
  holdIntegrations(() => ({
    rows: {
      integrations: { ...offeredWithoutSlack(), [provider]: INTEGRATION_STATUS.CONNECTED },
    },
  }));
  const { deliverIntegrations } = handHostReads({});
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.CUSTOM_MCP_SERVERS_READ]: () => Promise.resolve({ servers: [] }),
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  act(() =>
    root.render(withQueryClient(createElement(IntegrationsSection, { signedIn: true, workspace }))),
  );

  const notionMark = () =>
    [...container.querySelectorAll("section")]
      .find((each) => each.textContent?.startsWith("Connected"))
      ?.querySelector("svg");

  await vi.waitFor(() => expect(notionMark()).toBeTruthy());
  const before = notionMark();

  act(() =>
    deliverIntegrations({
      [WORKSPACE_ID]: {
        rows: {
          linear: { configured: false, organizations: [] },
          slack: { configured: false },
          sentry: { configured: false, installations: [] },
          discordConnected: true,
        },
      },
    }),
  );
  await vi.waitFor(() => expect(container.textContent).toContain("Discord"));

  expect(before?.isConnected).toBe(true);
  act(() => root.unmount());
});

function named(container: HTMLElement, words: string): HTMLElement | undefined {
  return [...container.querySelectorAll<HTMLElement>("button")].find(
    (button) => button.textContent === words,
  );
}

test("the list offers no Connect, and an app's page connects it from the header", async () => {
  const provider = INTEGRATION_PROVIDER.NOTION;
  const connect = vi.fn(() => Promise.resolve({ opened: true as const }));
  handState({});
  holdIntegrations(() => ({
    rows: {
      integrations: {
        ...offeredWithoutSlack(),
        [INTEGRATION_PROVIDER.LINEAR]: INTEGRATION_STATUS.EXPIRED,
      },
    },
  }));
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.CUSTOM_MCP_SERVERS_READ]: () => Promise.resolve({ servers: [] }),
    [ACT_KIND.INTEGRATIONS_CONNECT]: connect,
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  act(() => root.render(withQueryClient(createElement(IntegrationsSection, { signedIn: true }))));

  await vi.waitFor(() => expect(named(container, "Reconnect")).toBeDefined());
  expect(container.textContent).toContain("Notion");
  expect(named(container, "Connect")).toBeUndefined();

  const page = createElement(IntegrationProviderPage, { provider });
  act(() =>
    root.render(
      withQueryClient(createElement(SettingsPageColumn, { title: "Notion", children: page })),
    ),
  );

  await vi.waitFor(() => expect(container.textContent).toContain("No account connected"));
  const button = named(container, "Connect");
  expect(button?.closest("header")).not.toBeNull();
  await act(async () => button?.click());

  expect(connect).toHaveBeenCalledOnce();
  act(() => root.unmount());
});

test("a connected app's page adds an account from the header and disconnects from the row's menu", async () => {
  const provider = INTEGRATION_PROVIDER.NOTION;
  handState({});
  holdIntegrations(() => ({
    rows: {
      integrations: { ...offeredWithoutSlack(), [provider]: INTEGRATION_STATUS.CONNECTED },
      accounts: [
        { provider, connection: provider, label: "Relay", status: INTEGRATION_STATUS.CONNECTED },
      ],
      addable: [provider],
    },
  }));
  fakeActPort(fakeActPortCalls());

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const page = createElement(IntegrationProviderPage, { provider });
  act(() =>
    root.render(
      withQueryClient(createElement(SettingsPageColumn, { title: "Notion", children: page })),
    ),
  );

  await vi.waitFor(() => expect(named(container, "Add account")?.closest("header")).toBeTruthy());
  expect(container.textContent).toContain("Relay");
  expect(named(container, "Disconnect")).toBeUndefined();

  const more = container.querySelector<HTMLElement>('button[aria-haspopup="menu"]');
  await act(async () => more?.click());

  await vi.waitFor(() =>
    expect(
      [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent),
    ).toContain("Disconnect"),
  );
  act(() => root.unmount());
});

test("an app's logo is drawn whether its name is in the page or a phone's bar", () => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);

  for (const titled of [false, true]) {
    const props = {
      title: "Notion",
      mark: createElement("i", { id: "logo" }),
      description: "Agents can read pages.",
      titled,
      children: null,
    };

    act(() => root.render(createElement(SettingsPageColumn, props)));
    expect(container.querySelector("#logo")).not.toBeNull();
  }

  act(() => root.unmount());
});
