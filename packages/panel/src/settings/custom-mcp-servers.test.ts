// @vitest-environment jsdom

import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import {
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpServersAnswer,
} from "@repo/features/custom-mcp-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import "../query-client.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { customMcpUpdateRequest, editedForm } from "./custom-mcp-form.js";
import { CustomMcpServersSection } from "./custom-mcp-servers.js";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function serverAnswer(
  status: (typeof CUSTOM_MCP_STATUS)[keyof typeof CUSTOM_MCP_STATUS],
  tools: number,
): CustomMcpServersAnswer {
  return {
    servers: [
      {
        name: "mobbin",
        url: "https://mcp.mobbin.com",
        auth: CUSTOM_MCP_AUTH.OAUTH,
        status,
        tools,
        createdAt: 1_700_000_000_000,
      },
    ],
  };
}

function buttons(within: ParentNode): HTMLButtonElement[] {
  return [...within.querySelectorAll("button")];
}

function buttonNamed(within: ParentNode, text: string): HTMLButtonElement | undefined {
  return buttons(within).find((candidate) => candidate.textContent?.trim() === text);
}

test("refreshes a custom MCP server from Sign in to connected when the window regains focus", async () => {
  let standing = serverAnswer(CUSTOM_MCP_STATUS.SIGN_IN, 0);

  fakeActPort({
    [ACT_KIND.CUSTOM_MCP_SERVERS_READ]: () => Promise.resolve(standing),
  });

  handState(
    {},
    {
      account: {
        status: ACCOUNT_STATUS.SIGNED_IN,
        id: "user-1",
        email: "dean@example.com",
        name: "Dean",
        provider: ACCOUNT_PROVIDER.GITHUB,
      },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  act(() => root.render(withQueryClient(createElement(CustomMcpServersSection))));

  await vi.waitFor(() => expect(buttonNamed(container, "Sign in")).toBeDefined());

  standing = serverAnswer(CUSTOM_MCP_STATUS.CONNECTED, 8);

  act(() => {
    window.dispatchEvent(new Event("focus"));
  });

  await vi.waitFor(() => expect(buttonNamed(container, "Sign in")).toBeUndefined());
  expect(container.textContent).toContain("8 tools");
});

test("an edit left blank asks to keep the saved header value rather than sending an empty one", () => {
  const server = {
    name: "docs",
    url: "https://mcp.example.com",
    auth: CUSTOM_MCP_AUTH.HEADER,
    status: CUSTOM_MCP_STATUS.CONNECTED,
    tools: 2,
    createdAt: 1_700_000_000_000,
    headerName: "x-api-key",
  };

  const { headerName: _header, ...unkeyed } = server;
  const signedIn = { ...unkeyed, auth: CUSTOM_MCP_AUTH.OAUTH };
  const form = editedForm(server);

  const kept = {
    server: "docs",
    name: "docs",
    url: "https://mcp.example.com",
    auth: CUSTOM_MCP_AUTH.HEADER,
    headerName: "x-api-key",
  };

  expect(customMcpUpdateRequest(form, server)).toEqual(kept);
  expect(customMcpUpdateRequest({ ...form, headerValue: "new-key" }, server)).toEqual({
    ...kept,
    headerValue: "new-key",
  });
  expect(customMcpUpdateRequest(form, signedIn)).toBeUndefined();
});
