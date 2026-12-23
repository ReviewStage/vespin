import assert from "node:assert/strict";
import { CUSTOM_MCP_AUTH } from "@repo/features/custom-mcp-wire";
import { type ActPortClient, INTEGRATION_ACT_KIND } from "@repo/host/contract";
import { expect, test } from "vitest";
import { type ConnectBrowser, connectTabs } from "../src/app/connect-tab";

const SIGN_IN_URL = "https://mcp.example.com/authorize";

interface FakeTab {
  closed: boolean;
  address: string;
  readonly close: () => void;
  readonly location: { readonly replace: (url: string) => void };
  readonly sessionStorage: Pick<Storage, "setItem">;
}

function fakeTab(): FakeTab {
  const tab: FakeTab = {
    closed: false,
    address: "",
    close: () => {
      tab.closed = true;
    },
    location: {
      replace: (url) => {
        tab.address = url;
      },
    },
    sessionStorage: { setItem: () => {} },
  };

  return tab;
}

function connectWorld() {
  const tabs: FakeTab[] = [];
  const linked: string[] = [];

  const browser: ConnectBrowser = {
    openEmptyTab: () => {
      const tab = fakeTab();

      tabs.push(tab);

      return tab;
    },
    navigate: () => {},
    leave: (go) => go(),
    address: () => "/",
    openLink: (url) => linked.push(url),
  };

  const connect = connectTabs(browser);

  const opening = async () => {
    await Promise.resolve();
    connect.open(SIGN_IN_URL);
  };

  const procedures: Pick<
    ActPortClient,
    | typeof INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN
    | typeof INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_ADD
    | typeof INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_UPDATE
  > = {
    [INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN]: async () => {
      await opening();

      return { started: true };
    },
    [INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_ADD]: async () => {
      await opening();

      return { added: true, servers: [] };
    },
    [INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_UPDATE]: async () => {
      await opening();

      return { updated: true, servers: [] };
    },
  };

  // SAFETY: only the custom MCP procedures the test presses are read off this client.
  const host = procedures as ActPortClient;

  return { client: connect.portClient(host), tabs, linked };
}

test.each([
  {
    act: "sign in",
    press: (client: ActPortClient) =>
      client[INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN]({ name: "docs" }),
  },
  {
    act: "add with OAuth",
    press: (client: ActPortClient) =>
      client[INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_ADD]({
        name: "docs",
        url: "https://mcp.example.com",
        auth: CUSTOM_MCP_AUTH.OAUTH,
      }),
  },
  {
    act: "edit with OAuth",
    press: (client: ActPortClient) =>
      client[INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_UPDATE]({
        server: "docs",
        name: "docs",
        url: "https://mcp.example.com",
        auth: CUSTOM_MCP_AUTH.OAUTH,
      }),
  },
])("a custom MCP $act opens its sign-in page in the tab the press opened", async ({ press }) => {
  const { client, tabs, linked } = connectWorld();

  await press(client);

  assert.deepEqual(
    tabs.map((tab) => tab.address),
    [SIGN_IN_URL],
  );
  assert.deepEqual(linked, []);
});

test("adding a custom MCP server that signs in with a header opens no tab", async () => {
  const { client, tabs } = connectWorld();

  await client[INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_ADD]({
    name: "docs",
    url: "https://mcp.example.com",
    auth: CUSTOM_MCP_AUTH.HEADER,
    headerName: "Authorization",
    headerValue: "Bearer fixture",
  });

  assert.deepEqual(tabs, []);
});

test("renaming a custom MCP server opens no tab", async () => {
  const { client, tabs } = connectWorld();

  await client[INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_UPDATE]({ server: "docs", name: "wiki" });

  expect(tabs).toEqual([]);
});
