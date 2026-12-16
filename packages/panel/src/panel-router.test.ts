// @vitest-environment jsdom

import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { test, vi } from "vitest";
import { agentPageLoaded } from "./desktop/pages-on-demand.js";
import { createPanelRouter, landRoute, loadRouteChunksAt } from "./panel-router.js";

test("a tab that starts on an agent's page lands the page's code", async () => {
  const router = createPanelRouter(createMemoryHistory(), new QueryClient());

  await loadRouteChunksAt(router, "/acme/agent/agent-1");

  await vi.waitFor(() => assert.ok(agentPageLoaded()), { timeout: 5000 });
});

test("a landed router goes on following the tab's history once its landing is released", async () => {
  const history = createMemoryHistory({ initialEntries: ["/app"] });
  const router = createPanelRouter(history, new QueryClient());
  const landing = landRoute(router);
  await landing.loaded;
  const stopRendered = history.subscribe(router.load);

  landing.release();
  history.push("/acme");

  await vi.waitFor(() => assert.equal(router.state.location.pathname, "/acme"), { timeout: 5000 });
  stopRendered();
});

test("a link to the personal Integrations page lands on Connected accounts", async () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/settings/integrations/linear"] });
  const router = createPanelRouter(history, new QueryClient());
  const landing = landRoute(router);
  await landing.loaded;

  assert.equal(router.state.location.pathname, "/acme/settings/connected-accounts/linear");
  landing.release();
});
