// @vitest-environment jsdom

import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import type { McpClient } from "@repo/features/mcp-client-wire";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import "../query-client.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState, writeExperiments } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { CliSection } from "./cli-section.js";
import { McpSection } from "./mcp-clients-section.js";

const SERVER_URL = "https://app.example.com/api/mcp";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function client(clientId: string, name: string): McpClient {
  return {
    clientId,
    name,
    redirectUris: ["http://localhost:51703/callback"],
    allowedAt: 1_700_000_000_000,
    lastRefreshedAt: null,
  };
}

function press(text: string): void {
  const found = [...document.querySelectorAll<HTMLElement>("button, [role=menuitem]")].find(
    (each) => each.textContent?.trim() === text || each.getAttribute("aria-label") === text,
  );

  if (found === undefined) throw new Error(`No ${text} to press`);
  act(() => found.click());
}

function holding(clients: readonly McpClient[]): Parameters<typeof handState>[1] {
  return {
    account: {
      status: ACCOUNT_STATUS.SIGNED_IN,
      id: "user-1",
      email: "dean@example.com",
      name: "Dean",
      provider: ACCOUNT_PROVIDER.GITHUB,
    },
    [LIVE_READ.MCP_CLIENTS]: { "user-1": { rows: { serverUrl: SERVER_URL, clients } } },
  };
}

test("Cancel and new MCP grants close setup, including a reconnect with the same client ID", async () => {
  const listed = client("chatgpt", "ChatGPT");

  const signedIn = [
    { ...listed, lastRefreshedAt: 1_700_000_000_500 },
    client(FIRST_PARTY_OAUTH_CLIENT_ID.CLI, "Vespin CLI"),
  ];

  handState({}, holding([listed]));
  fakeActPort({
    [ACT_KIND.MCP_CLIENTS_REVOKE]: async () => ({ serverUrl: SERVER_URL, clients: signedIn }),
  });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(Fragment, null, createElement(McpSection), createElement(CliSection)),
      ),
    ),
  );

  const command = `codex mcp add vespin --url ${SERVER_URL}`;

  const open = async () => {
    press("Connect");
    await vi.waitFor(() => press("Codex"));
    await vi.waitFor(() => expect(container.textContent).toContain(command));
  };

  await vi.waitFor(() => expect(container.textContent).toContain("ChatGPT"));
  expect(container.textContent).not.toContain(command);

  await open();
  press("Cancel");
  expect(container.textContent).not.toContain(command);

  await open();
  expect(container.textContent).not.toContain("dean@example.com");
  act(() => writeExperiments({}, holding(signedIn)));
  await vi.waitFor(() => expect(container.textContent).toContain("dean@example.com"));
  expect(container.textContent).toContain(command);

  const app = client("codex", "Codex");
  act(() => writeExperiments({}, holding([...signedIn, app])));
  await vi.waitFor(() => expect(container.textContent).not.toContain(command));
  expect(container.textContent).toContain("Codex");

  press("Codex actions");
  await vi.waitFor(() => press("Disconnect"));
  await vi.waitFor(() => press("Disconnect agent"));
  await vi.waitFor(() => expect(container.textContent).toContain("Disconnected"));

  act(() => writeExperiments({}, holding(signedIn)));
  await open();
  expect(container.textContent).toContain("Disconnected");

  const reconnected = { ...app, allowedAt: 1_700_000_001_000 };
  act(() => writeExperiments({}, holding([...signedIn, reconnected])));
  await vi.waitFor(() => expect(container.textContent).not.toContain("Disconnected"));
  expect(container.textContent).not.toContain(command);
  expect(container.querySelector('button[aria-label="Codex actions"]')).not.toBeNull();

  act(() => writeExperiments({}, holding(signedIn)));
  await vi.waitFor(() => expect(container.textContent).not.toContain("Codex"));
});
