// @vitest-environment jsdom

import { customMcpUpdateRequest, editedForm } from "@repo/features/custom-mcp-form";
import {
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpServersAnswer,
} from "@repo/features/custom-mcp-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import "../query-client.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState, writeExperiments } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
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

test("redraws a custom MCP server from Sign in to connected once the host reads it again", async () => {
  const heldAs = (servers: CustomMcpServersAnswer) => ({
    [LIVE_READ.CUSTOM_MCP_SERVERS]: { w1: { rows: servers } },
  });

  fakeActPort({});
  handState({}, heldAs(serverAnswer(CUSTOM_MCP_STATUS.SIGN_IN, 0)));

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  act(() =>
    root.render(withQueryClient(createElement(CustomMcpServersSection, { workspaceId: "w1" }))),
  );

  await vi.waitFor(() => expect(buttonNamed(container, "Sign in")).toBeDefined());

  act(() => writeExperiments({}, heldAs(serverAnswer(CUSTOM_MCP_STATUS.CONNECTED, 8))));

  await vi.waitFor(() => expect(buttonNamed(container, "Sign in")).toBeUndefined());
  expect(container.textContent).toContain("8 tools");
});

test("an edit sends a rename alone, and keeps a saved header value left blank", () => {
  const server = {
    name: "docs",
    url: "https://mcp.example.com",
    auth: CUSTOM_MCP_AUTH.HEADER,
    status: CUSTOM_MCP_STATUS.CONNECTED,
    tools: 2,
    createdAt: 1_700_000_000_000,
    headerName: "x-api-key",
  };

  const form = editedForm(server);
  const moved = { ...form, url: "https://mcp.example.com/v2" };

  const kept = {
    server: "docs",
    name: "docs",
    url: moved.url,
    auth: CUSTOM_MCP_AUTH.HEADER,
    headerName: "x-api-key",
  };

  expect(customMcpUpdateRequest({ ...form, name: "wiki" }, server)).toEqual({
    server: "docs",
    name: "wiki",
  });
  expect(customMcpUpdateRequest(moved, server)).toEqual(kept);
  expect(customMcpUpdateRequest({ ...moved, headerValue: "new-key" }, server)).toEqual({
    ...kept,
    headerValue: "new-key",
  });
  expect(customMcpUpdateRequest({ ...form, url: "http://plain" }, server)).toBeUndefined();

  const elsewhere = { ...form, url: "https://mcp.example.org" };

  expect(customMcpUpdateRequest(elsewhere, server)).toBeUndefined();
  expect(customMcpUpdateRequest({ ...elsewhere, headerValue: "new-key" }, server)).toMatchObject({
    url: "https://mcp.example.org",
    headerValue: "new-key",
  });

  const { headerName: _header, ...unkeyed } = server;

  expect(customMcpUpdateRequest(form, { ...unkeyed, auth: CUSTOM_MCP_AUTH.OAUTH })).toBeUndefined();
});
