// @vitest-environment jsdom

import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { expect, onTestFinished, test, vi } from "vitest";
import { HomePlace } from "./desktop/desktop-shell.js";
import { agentPageLoaded } from "./desktop/pages-on-demand.js";
import { createPanelRouter, landRoute, loadRouteChunksAt } from "./panel-router.js";
import { FAKE_ANSWER, fakeActs } from "./testing/app-bridge.js";
import { handState } from "./testing/app-state.js";
import { drawAppWindow, letAppWindowGo } from "./testing/app-window.js";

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

test("an old settings/integrations link lands on the Integrations page", async () => {
  const history = createMemoryHistory({ initialEntries: ["/acme/settings/integrations/linear"] });
  const router = createPanelRouter(history, new QueryClient());
  const landing = landRoute(router);
  await landing.loaded;

  assert.equal(router.state.location.pathname, "/acme/settings/connected-accounts/linear");
  landing.release();
});

test("old Workspace app links land on their Integrations pages", async () => {
  for (const [was, now] of [
    ["/acme/settings/workspace/slack", "/acme/settings/connected-accounts/slack"],
    ["/app/settings/workspace/slack", "/app/settings/connected-accounts/slack"],
    ["/acme/settings/workspace/github", "/acme/settings/connected-accounts/github"],
    ["/app/settings/workspace/sentry", "/app/settings/connected-accounts/sentry"],
    ["/acme/settings/workspace/linear", "/acme/settings/connected-accounts/linear"],
  ] as const) {
    const router = createPanelRouter(
      createMemoryHistory({ initialEntries: [was] }),
      new QueryClient(),
    );

    const landing = landRoute(router);
    await landing.loaded;

    assert.equal(router.state.location.pathname, now);
    landing.release();
  }
});

test("a route that is not lazy draws our reload state when its page throws", async () => {
  const router = createPanelRouter(createMemoryHistory(), new QueryClient());
  const home = router.routesByPath["/app"];
  onTestFinished(() => {
    letAppWindowGo();
    home.update({ component: HomePlace });
  });
  home.update({
    component: () => {
      throw new Error("The home page threw.");
    },
  });
  fakeActs({
    act: () => Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." }),
  });
  handState({});

  await drawAppWindow();

  expect(document.querySelector('[role="alert"]')?.textContent).toContain(
    "This page could not be shown.",
  );
});
