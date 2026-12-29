import assert from "node:assert/strict";
import { CUSTOM_MCP_AUTH } from "@repo/features/custom-mcp-wire";
import { actPortHandlerOf } from "@repo/host/act-port";
import { workspaceProcedures } from "@repo/host/act-port/testing";
import {
  type ActPortCallContext,
  type ActPortClient,
  actPortContract,
  INTEGRATION_ACT_KIND,
  WORKSPACE_ACT_KIND,
} from "@repo/host/contract";
import { actPort, installActPort } from "@repo/panel/app-bridge";
import { Context, Deferred, Effect } from "effect";
import { expect, onTestFinished, test } from "vitest";
import { type ConnectBrowser, connectTabs } from "../src/app/connect-tab";

const SIGN_IN_URL = "https://mcp.example.com/authorize";

type PressedOptions = { readonly context?: ActPortCallContext } | undefined;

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

  const opening = async (options: PressedOptions) => {
    await Promise.resolve();
    connect.open(SIGN_IN_URL, options?.context?.press);
  };

  const procedures: Pick<
    ActPortClient,
    | typeof INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN
    | typeof INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_ADD
    | typeof INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_UPDATE
  > = {
    [INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN]: async (_input, options) => {
      await opening(options);

      return { started: true };
    },
    [INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_ADD]: async (_input, options) => {
      await opening(options);

      return { added: true, servers: [] };
    },
    [INTEGRATION_ACT_KIND.CUSTOM_MCP_SERVERS_UPDATE]: async (_input, options) => {
      await opening(options);

      return { updated: true, servers: [] };
    },
  };

  // SAFETY: only the custom MCP procedures the test presses are read off this client.
  const host = procedures as ActPortClient;

  return { client: connect.portClient(host), connect, tabs, linked };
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

test("overlapping connects answered in reverse each open in their own tab, and another address opens as a link", async () => {
  const slackUrl = "https://slack.com/oauth/v2/authorize";
  const linearUrl = "https://linear.app/oauth/authorize";
  const docsUrl = "https://example.com/docs";
  const slack = Deferred.makeUnsafe<string>();
  const linear = Deferred.makeUnsafe<string>();
  const unasked = () => Effect.die("only the two installs are pressed");
  const { connect, tabs, linked } = connectWorld();

  const handler = actPortHandlerOf(
    workspaceProcedures(
      { openExternal: async (url, _landing, press) => connect.open(url, press) },
      {
        WORKSPACE_SLACK_BOT_INSTALL: () => Deferred.await(slack),
        WORKSPACE_LINEAR_INSTALL: () => Deferred.await(linear),
        WORKSPACE_GITHUB_CONNECT: unasked,
        WORKSPACE_SENTRY_INSTALL: unasked,
        SLACK_MANAGER_APP_INSTALL_URL: unasked,
        SLACK_MEMBER_TOKEN_CONNECT: unasked,
        WORKSPACE_BILLING_SETUP: unasked,
        WORKSPACE_BILLING_PORTAL: unasked,
      },
    ),
  );

  const { port1, port2 } = new MessageChannel();

  handler.upgrade(port2, {
    context: () => ({
      actor: { sender: undefined, panel: true },
      trusted: true,
      "effect/context": Context.empty(),
    }),
  });
  port2.start();
  const uninstall = installActPort(port1, connect.portClient);
  onTestFinished(() => {
    uninstall();
    port1.close();
    port2.close();
  });

  const workspaceId = "11111111-1111-4111-8111-111111111111";
  const first = actPort()[WORKSPACE_ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL]({ workspaceId });
  const second = actPort()[WORKSPACE_ACT_KIND.WORKSPACE_LINEAR_INSTALL]({ workspaceId });

  Deferred.doneUnsafe(linear, Effect.succeed(linearUrl));
  await second;
  connect.open(docsUrl);
  Deferred.doneUnsafe(slack, Effect.succeed(slackUrl));
  await first;

  expect(tabs.map((tab) => tab.address)).toEqual([slackUrl, linearUrl]);
  expect(linked).toEqual([docsUrl]);
});

test("the tab's port answers every procedure the host serves, its pushes among them", () => {
  const { client } = connectWorld();

  expect(Object.keys(client).toSorted()).toEqual(Object.keys(actPortContract).toSorted());
});
