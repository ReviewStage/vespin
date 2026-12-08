// @vitest-environment jsdom

import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { test, vi } from "vitest";
import { agentPageLoaded } from "./desktop/pages-on-demand.js";
import { createPanelRouter, loadRouteChunksAt } from "./panel-router.js";

test("a tab that starts on an agent's page lands the page's code", async () => {
  const router = createPanelRouter(createMemoryHistory(), new QueryClient());

  await loadRouteChunksAt(router, "/acme/agent/agent-1");

  await vi.waitFor(() => assert.ok(agentPageLoaded()), { timeout: 5000 });
});
