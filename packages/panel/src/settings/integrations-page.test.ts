// @vitest-environment jsdom

import {
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_SIGN_IN_FAILURE,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  type IntegrationStatus,
} from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { SLACK_CONFIG_TOKEN_WORDS } from "@repo/features/slack-config-token-view";
import { SLACK_MANAGER_APP_ROW_STATE } from "@repo/features/slack-manager-app-wire";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { SETTINGS_SEARCH_ANCHOR_ATTRIBUTE } from "@repo/settings/settings-anchors";
import { GITHUB_TOKEN_LINK } from "@repo/settings/settings-views";
import { SETTINGS_ROWS_LOOK, SettingsPageColumn, SettingsRowsLookProvider } from "@repo/ui";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { handHostReads, handState, holdIntegrations } from "../testing/app-state.js";
import { type } from "../testing/automations-page.js";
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

const WORKSPACE: Workspace = {
  id: WORKSPACE_ID,
  name: "Acme",
  memberCount: 2,
  role: WORKSPACE_ROLE.ADMIN,
  github: null,
};

function mountSlack(
  status: IntegrationStatus,
  acts: Parameters<typeof fakeActPort>[0],
  team: { team?: { id: string; name: string } } = { team: { id: "T0ACME", name: "Acme Slack" } },
  shown: "page" | "list" = "page",
  configured = true,
) {
  const slack = INTEGRATION_PROVIDER.SLACK;

  handState(
    {},
    {
      [LIVE_READ.WORKSPACE_INTEGRATIONS]: {
        [WORKSPACE_ID]: {
          rows: {
            linear: { configured: false, organizations: [] },
            slack: { configured, ...team },
            sentry: { configured: false, installations: [] },
          },
        },
      },
    },
  );
  holdIntegrations(() => ({
    rows: { integrations: { ...offeredWithoutSlack(), [slack]: status } },
  }));
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () => Promise.resolve({ saved: true }),
    [ACT_KIND.SLACK_MEMBER_TOKEN_READ]: () => Promise.resolve({ connected: false }),
    [ACT_KIND.SLACK_MANAGER_APP_LIST]: () =>
      Promise.resolve({
        managers: [
          { agentId: "agent-docs", title: "Docs", state: SLACK_MANAGER_APP_ROW_STATE.NONE },
          { agentId: "agent-triage", title: "Triage", state: SLACK_MANAGER_APP_ROW_STATE.CREATED },
          { agentId: "agent-ops", title: "Ops", state: SLACK_MANAGER_APP_ROW_STATE.INSTALLED },
        ],
      }),
    ...acts,
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);

  const page = createElement(IntegrationsSection, {
    signedIn: true,
    workspace: WORKSPACE,
    sub: shown === "page" ? slack : undefined,
  });

  act(() =>
    root.render(
      withQueryClient(createElement(SettingsPageColumn, { title: "Slack", children: page })),
    ),
  );
  onTestFinished(() => act(() => root.unmount()));

  return container;
}

function sectionTitled(container: HTMLElement, title: string): HTMLElement | undefined {
  return [...container.querySelectorAll("section")].find(
    (section) => section.querySelector("h2, h3")?.textContent === title,
  );
}

test("Slack's page has Workspace, You, and the Managers in and not in Slack, with one Connect on your row", async () => {
  const connect = vi.fn(() => Promise.resolve({ opened: true as const }));

  const container = mountSlack(INTEGRATION_STATUS.DISCONNECTED, {
    [ACT_KIND.INTEGRATIONS_CONNECT]: connect,
  });

  await vi.waitFor(() => expect(sectionTitled(container, "Not in Slack")).toBeDefined());
  expect([...container.querySelectorAll("h2")].map((head) => head.textContent)).toEqual([
    "Workspace",
    "You",
    "Managers",
  ]);
  expect(sectionTitled(container, "Workspace")?.textContent).toContain("Acme Slack");
  expect(sectionTitled(container, "In Slack")?.textContent).toContain("Ops");

  const rest = sectionTitled(container, "Not in Slack");
  expect(rest?.textContent).not.toContain("Ops");
  expect([...(rest?.querySelectorAll("button") ?? [])].map((each) => each.textContent)).toEqual([
    "",
    "Add to Slack",
    "Add to Slack",
  ]);

  const you = sectionTitled(container, "You");
  expect(you?.textContent).toBe("YouSlack accountConnect");
  expect(named(container, "Connect account")).toBeUndefined();
  await act(async () => named(container, "Connect")?.click());
  expect(connect).toHaveBeenCalledOnce();
});

test("a Slack connected for replies alone stays listed and can be disconnected", async () => {
  const disconnect = vi.fn(() => Promise.resolve({ connected: false }));

  const container = mountSlack(INTEGRATION_STATUS.DISCONNECTED, {
    [ACT_KIND.SLACK_MEMBER_TOKEN_READ]: () => Promise.resolve({ connected: true }),
    [ACT_KIND.SLACK_MEMBER_TOKEN_DISCONNECT]: disconnect,
  });

  await vi.waitFor(() =>
    expect(sectionTitled(container, "You")?.textContent).toContain("Acme Slack"),
  );
  expect(named(container, "Connect")).toBeDefined();

  const more = sectionTitled(container, "You")?.querySelector<HTMLElement>(
    'button[aria-haspopup="menu"]',
  );

  await act(async () => more?.click());

  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (each) => each.textContent === "Disconnect",
  );

  await act(async () => item?.click());
  expect(disconnect).toHaveBeenCalledOnce();
});

test("Managers wait for the bot, and the one already in Slack stays listed", async () => {
  const container = mountSlack(INTEGRATION_STATUS.DISCONNECTED, {}, {});

  await vi.waitFor(() => expect(sectionTitled(container, "In Slack")).toBeDefined());

  expect(sectionTitled(container, "Workspace")?.querySelector("button")?.textContent).toBe(
    "Connect",
  );
  expect(sectionTitled(container, "Not in Slack")?.textContent).toContain(
    "Connect the Vespin Slack bot first",
  );
  expect(named(container, "Add to Slack")).toBeUndefined();
});

test("Slack's Workspace section is left out when the bot is not configured and not connected", async () => {
  const container = mountSlack(INTEGRATION_STATUS.DISCONNECTED, {}, {}, "page", false);

  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect([...container.querySelectorAll("h2")].map((head) => head.textContent)).toEqual(["You"]);
  expect(container.textContent).not.toContain("isn't available here");
});

test("a connected Slack bot stays listed when the bot is no longer configured", async () => {
  const container = mountSlack(INTEGRATION_STATUS.DISCONNECTED, {}, undefined, "page", false);

  await vi.waitFor(() =>
    expect(sectionTitled(container, "Workspace")?.textContent).toContain("Acme Slack"),
  );
});

test("the token steps stand in for Managers with no Slack app until the tokens are saved", async () => {
  let saved = false;

  const save = vi.fn(() => {
    saved = true;

    return Promise.resolve({ saved });
  });

  const container = mountSlack(INTEGRATION_STATUS.DISCONNECTED, {
    [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () => Promise.resolve({ saved }),
    [ACT_KIND.SLACK_CONFIG_TOKEN_SAVE]: save,
  });

  await vi.waitFor(() => expect(sectionTitled(container, "Add Managers to Slack")).toBeDefined());
  const waiting = sectionTitled(container, "Not in Slack");
  expect(waiting?.textContent).toContain("Triage");
  expect(waiting?.textContent).not.toContain("Docs");

  for (const field of container.querySelectorAll<HTMLInputElement>('input[type="password"]')) {
    type(field, "xoxe-fixture-token-0001");
  }

  await act(async () => named(container, "Save tokens")?.click());

  await vi.waitFor(() =>
    expect(sectionTitled(container, "Not in Slack")?.textContent).toContain("Docs"),
  );
  expect(save).toHaveBeenCalledOnce();
  expect(sectionTitled(container, "Add Managers to Slack")).toBeUndefined();
});

test("a failed read of the tokens says so and can be tried again", async () => {
  let reached = false;

  const container = mountSlack(INTEGRATION_STATUS.DISCONNECTED, {
    [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: () =>
      reached ? Promise.resolve({ saved: true }) : Promise.reject(new Error("Unreached")),
  });

  await vi.waitFor(() =>
    expect(container.textContent).toContain(SLACK_CONFIG_TOKEN_WORDS.READ_FAILED),
  );
  reached = true;
  await act(async () => named(container, "Try again")?.click());

  await vi.waitFor(() =>
    expect(container.querySelector('[aria-label="Slack tokens actions"]')).not.toBeNull(),
  );
  expect(container.textContent).not.toContain(SLACK_CONFIG_TOKEN_WORDS.READ_FAILED);
});

test("replies sent through the agents' Slack offer no Disconnect when a later read fails", async () => {
  let reached = true;

  const container = mountSlack(INTEGRATION_STATUS.CONNECTED, {
    [ACT_KIND.SLACK_MEMBER_TOKEN_READ]: () =>
      reached
        ? Promise.resolve({ connected: true, throughAgents: true as const })
        : Promise.reject(new Error("Unreached")),
  });

  await vi.waitFor(() => expect(sectionTitled(container, "In Slack")).toBeDefined());
  expect(named(container, "Try again")).toBeUndefined();
  reached = false;
  await act(async () => window.dispatchEvent(new Event("visibilitychange")));

  await vi.waitFor(() => expect(named(container, "Try again")).toBeDefined());
  expect(container.querySelector('[aria-label="Acme Slack actions"]')).toBeNull();
});

test("saved tokens can be removed when every Manager is in Slack", async () => {
  const container = mountSlack(INTEGRATION_STATUS.DISCONNECTED, {
    [ACT_KIND.SLACK_MANAGER_APP_LIST]: () =>
      Promise.resolve({
        managers: [
          { agentId: "agent-ops", title: "Ops", state: SLACK_MANAGER_APP_ROW_STATE.INSTALLED },
        ],
      }),
  });

  await vi.waitFor(() =>
    expect(container.querySelector('[aria-label="Slack tokens actions"]')).not.toBeNull(),
  );
});

test("a member not offered the Slack integration still links their account to the workspace's Slack", async () => {
  const connect = vi.fn(() => Promise.resolve(undefined));

  const container = mountSlack(INTEGRATION_STATUS.UNAVAILABLE, {
    [ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT]: connect,
  });

  await vi.waitFor(() => expect(named(container, "Connect")).toBeDefined());
  await act(async () => named(container, "Connect")?.click());

  expect(connect).toHaveBeenCalledOnce();
});

test("agents connected to another Slack team leave a Connect for the workspace's own", async () => {
  const connect = vi.fn(() => Promise.resolve(undefined));

  const container = mountSlack(INTEGRATION_STATUS.CONNECTED, {
    [ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT]: connect,
  });

  await vi.waitFor(() =>
    expect(sectionTitled(container, "You")?.textContent).toContain("Acme Slack"),
  );
  await act(async () => named(container, "Connect")?.click());

  expect(connect).toHaveBeenCalledOnce();
});

test("the list still opens Slack for a member not offered the Slack integration", async () => {
  const container = mountSlack(INTEGRATION_STATUS.UNAVAILABLE, {}, undefined, "list");

  await vi.waitFor(() =>
    expect(sectionTitled(container, "Workspace")?.textContent).toContain("Slack"),
  );
});

test("why an account could not connect stays out of session replay", async () => {
  const container = mountSlack(INTEGRATION_STATUS.UNAVAILABLE, {
    [ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT]: () => Promise.reject(new Error("Unreached")),
  });

  await vi.waitFor(() => expect(named(container, "Connect")).toBeDefined());
  await act(async () => named(container, "Connect")?.click());
  await vi.waitFor(() => expect(container.textContent).toContain(ACT_UNREACHED_WORDS));

  for (const masked of container.querySelectorAll(`.${REPLAY_PRIVATE}`)) masked.remove();
  expect(container.textContent).not.toContain(ACT_UNREACHED_WORDS);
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
          status: INTEGRATION_STATUS.DISCONNECTED,
        },
      ],
      signInFailures: [
        {
          provider,
          connection: `${provider}-2`,
          reason: INTEGRATION_SIGN_IN_FAILURE.CANCELED,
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

  expect(section?.textContent).toMatch(/^Workspace/);
  expect(section?.textContent).toContain("managers can read public channels and threads");
  expect(section?.querySelector("button")).toBeNull();

  draw(unflagged);
  await vi.waitFor(() => expect(container.textContent).toContain("Notion"));
  expect(container.textContent).not.toContain("Discord");
  act(() => root.unmount());
});

test("Discord arriving on an open page leaves the rows beside it standing", async () => {
  const workspace = {
    ...workspaceNamed(WORKSPACE_ID, "Acme"),
    github: { login: "acme", active: true },
  };

  handState({});
  holdIntegrations(() => ({ rows: { integrations: offeredWithoutSlack() } }));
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

  const githubMark = () =>
    [...container.querySelectorAll("section")]
      .find((each) => each.textContent?.startsWith("Workspace"))
      ?.querySelector("svg");

  await vi.waitFor(() => expect(githubMark()).toBeTruthy());
  const before = githubMark();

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

test("the list marks an expired app and offers no button, and an app's page connects it from the header", async () => {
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

  const marked = await vi.waitFor(() => {
    const mark = container.querySelector(".ui-settings-attention-mark");
    expect(mark?.textContent).toBe("(Sign-in expired)");

    return mark?.closest(".ui-settings-row");
  });

  expect(marked?.textContent).toContain("Linear");
  const described = marked?.querySelector("button")?.getAttribute("aria-describedby") ?? "";
  expect(document.getElementById(described)?.textContent).toBe("(Sign-in expired)");
  expect(container.textContent).toContain("Notion");
  expect(named(container, "Reconnect")).toBeUndefined();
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

test("a waiting sign-in reads Connecting in the list, and the app's page reopens or cancels it", async () => {
  const provider = INTEGRATION_PROVIDER.NOTION;
  handState({});
  holdIntegrations(() => ({
    rows: { integrations: { ...offeredWithoutSlack(), [provider]: INTEGRATION_STATUS.PENDING } },
  }));
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.CUSTOM_MCP_SERVERS_READ]: () => Promise.resolve({ servers: [] }),
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  onTestFinished(() => act(() => root.unmount()));

  const show = (sub?: IntegrationProvider) =>
    act(() =>
      root.render(
        withQueryClient(
          createElement(SettingsRowsLookProvider, {
            value: SETTINGS_ROWS_LOOK.PHONE,
            children: createElement(IntegrationsSection, { signedIn: true, sub }),
          }),
        ),
      ),
    );

  show();
  await vi.waitFor(() => expect(container.textContent).toContain("Connecting"));
  expect(container.textContent).not.toContain("Waiting for");
  expect(named(container, "Cancel")).toBeUndefined();
  expect(named(container, "Reopen")).toBeUndefined();

  show(provider);
  await vi.waitFor(() => expect(named(container, "Reopen")).toBeDefined());
  expect(named(container, "Cancel")).toBeDefined();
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

function menuItemNamed(words: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent === words,
  );
}

const TEAM_READS = {
  linear: { configured: true, organizations: [{ organizationId: "linear-acme", name: "Acme HQ" }] },
  slack: { configured: false },
  sentry: { configured: true, installations: [] },
};

function mountApp(
  sub: IntegrationProvider | undefined,
  {
    role = WORKSPACE_ROLE.ADMIN,
    installed = null,
    unoffered,
    github = INTEGRATION_STATUS.DISCONNECTED,
    unread = false,
  }: {
    role?: Workspace["role"];
    installed?: Workspace["github"];
    unoffered?: boolean;
    github?: IntegrationStatus;
    unread?: boolean;
  } = {},
  acts: Parameters<typeof fakeActPort>[0] = {},
) {
  handState({}, { [LIVE_READ.WORKSPACE_INTEGRATIONS]: { [WORKSPACE_ID]: { rows: TEAM_READS } } });
  holdIntegrations(() =>
    unread
      ? undefined
      : {
          rows: {
            integrations: {
              ...offeredWithoutSlack(),
              [INTEGRATION_PROVIDER.GITHUB]: github,
              ...(unoffered && {
                [INTEGRATION_PROVIDER.LINEAR]: INTEGRATION_STATUS.UNAVAILABLE,
                [INTEGRATION_PROVIDER.SENTRY]: INTEGRATION_STATUS.UNAVAILABLE,
              }),
            },
          },
        },
  );
  fakeActPort({ ...fakeActPortCalls(), ...acts });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);

  const page = createElement(IntegrationsSection, {
    signedIn: true,
    workspace: { ...WORKSPACE, role, github: installed },
    sub,
  });

  act(() =>
    root.render(
      withQueryClient(createElement(SettingsPageColumn, { title: "App", children: page })),
    ),
  );
  onTestFinished(() => act(() => root.unmount()));

  return container;
}

test("GitHub, Linear, and Sentry show You, then Workspace, each connected from its own row", async () => {
  for (const provider of [
    INTEGRATION_PROVIDER.GITHUB,
    INTEGRATION_PROVIDER.LINEAR,
    INTEGRATION_PROVIDER.SENTRY,
  ]) {
    const container = mountApp(provider);

    await vi.waitFor(() =>
      expect(named(sectionTitled(container, "You") ?? container, "Connect")).toBeDefined(),
    );
    expect(container.querySelector("header button")).toBeNull();
    expect([...container.querySelectorAll("h2")].map((head) => head.textContent)).toEqual([
      "You",
      "Workspace",
    ]);
  }
});

test("GitHub's token stands under You whether the GitHub account is unread, connected, not connected, or not offered", async () => {
  for (const { says, ...shown } of [
    { unread: true, says: "You" },
    { github: INTEGRATION_STATUS.CONNECTED, says: "GitHub account" },
    { github: INTEGRATION_STATUS.DISCONNECTED, says: "GitHub account" },
    { github: INTEGRATION_STATUS.UNAVAILABLE, says: "GitHub isn't available here." },
  ]) {
    const container = mountApp(INTEGRATION_PROVIDER.GITHUB, shown);

    await vi.waitFor(() => {
      const you = sectionTitled(container, "You");

      expect(you?.textContent).toContain(says);
      expect(
        you?.querySelector(`[${SETTINGS_SEARCH_ANCHOR_ATTRIBUTE}="${GITHUB_TOKEN_LINK.section}"]`)
          ?.textContent,
      ).toContain("GitHub personal access token");
    });
  }
});

test("a workspace's Linear is disconnected from its row's menu, by an owner or admin alone", async () => {
  const sent: unknown[] = [];

  const container = mountApp(
    INTEGRATION_PROVIDER.LINEAR,
    {},
    {
      [ACT_KIND.WORKSPACE_LINEAR_DISCONNECT]: (payload) => {
        sent.push(payload);

        return Promise.resolve({ configured: true, organizations: [] });
      },
    },
  );

  await vi.waitFor(() =>
    expect(sectionTitled(container, "Workspace")?.textContent).toContain("Acme HQ"),
  );
  await act(async () => sectionTitled(container, "Workspace")?.querySelector("button")?.click());
  expect(menuItemNamed("Manage in Linear")).toBeDefined();
  await act(async () => menuItemNamed("Disconnect")?.click());
  await act(async () => named(document.body, "Disconnect Linear")?.click());
  await vi.waitFor(() =>
    expect(sent).toEqual([{ workspaceId: WORKSPACE_ID, organizationId: "linear-acme" }]),
  );

  const member = mountApp(INTEGRATION_PROVIDER.LINEAR, { role: WORKSPACE_ROLE.MEMBER });
  await vi.waitFor(() =>
    expect(sectionTitled(member, "Workspace")?.textContent).toContain("Acme HQ"),
  );
  expect(sectionTitled(member, "Workspace")?.querySelector("button")).toBeNull();
});

test("a workspace's Sentry connects from its row, and members see no Connect", async () => {
  const sent: unknown[] = [];

  const container = mountApp(
    INTEGRATION_PROVIDER.SENTRY,
    {},
    {
      [ACT_KIND.WORKSPACE_SENTRY_INSTALL]: (payload) => {
        sent.push(payload);

        return Promise.resolve();
      },
    },
  );

  const connect = () => {
    const section = sectionTitled(container, "Workspace");

    return section === undefined ? undefined : named(section, "Connect");
  };

  await vi.waitFor(() => expect(connect()).toBeDefined());
  await act(async () => connect()?.click());
  expect(sent).toEqual([{ workspaceId: WORKSPACE_ID }]);

  const member = mountApp(INTEGRATION_PROVIDER.SENTRY, { role: WORKSPACE_ROLE.MEMBER });
  await vi.waitFor(() =>
    expect(sectionTitled(member, "Workspace")?.textContent).toContain("No account connected"),
  );
  expect(sectionTitled(member, "Workspace")?.querySelector("button")).toBeNull();
});

test("a member of a workspace with no GitHub sees that no account is connected, and no row to press", async () => {
  const member = mountApp(INTEGRATION_PROVIDER.GITHUB, { role: WORKSPACE_ROLE.MEMBER });

  await vi.waitFor(() =>
    expect(sectionTitled(member, "Workspace")?.textContent).toBe("WorkspaceNo account connected"),
  );
});

test("the list keeps Linear and Sentry for a member offered only the workspace's connection", async () => {
  const container = mountApp(undefined, { unoffered: true });

  await vi.waitFor(() => expect(container.textContent).toContain("Linear"));
  expect(container.textContent).toContain("Sentry");
});

test("an app only the workspace has connected is listed under Workspace, apart from yours and the rest", async () => {
  const container = mountApp(undefined, {
    github: INTEGRATION_STATUS.CONNECTED,
    installed: { login: "acme", active: true },
  });

  await vi.waitFor(() =>
    expect(sectionTitled(container, "Workspace")?.textContent).toBe("WorkspaceLinearAcme HQ"),
  );
  expect(sectionTitled(container, "You")?.textContent).toBe("YouGitHub");

  const rest = sectionTitled(container, "Not connected")?.textContent;
  expect(rest).toContain("Sentry");
  expect(rest).not.toContain("Linear");
  expect(rest).not.toContain("GitHub");

  type(container.querySelector<HTMLInputElement>("search input"), "acme hq");

  await vi.waitFor(() => expect(sectionTitled(container, "Not connected")).toBeUndefined());
  expect(sectionTitled(container, "You")).toBeUndefined();
  expect(sectionTitled(container, "Workspace")?.textContent).toBe("WorkspaceLinearAcme HQ");
});
