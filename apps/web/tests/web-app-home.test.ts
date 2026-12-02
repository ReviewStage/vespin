// @vitest-environment jsdom
import assert from "node:assert/strict";
import "@repo/panel/testing/match-media";
import "@repo/ui/testing/resize-observer";
import { afterEach, test, vi } from "vitest";
import { mountWebApp, type WebApp } from "../src/app/web-root";
import { fakeService } from "./support/fake-service";

/**
 * The web app's root over a standing cookie session: the shared host in the
 * tab signs in from the session the service names, reads the account's tasks
 * from the service, and the panel opens on the workspace's root, the
 * Chief of Staff's page, its row heading the sidebar. One mount per
 * file, because the panel's state read is the tab's once.
 */

let app: WebApp | undefined;

afterEach(async () => {
  await app?.close();
  localStorage.clear();
});

test("with a session, the panel opens signed in on the Chief of Staff's page", async () => {
  const service = fakeService({ signedIn: true });
  const root = document.createElement("div");
  document.body.append(root);

  app = await mountWebApp(root, { httpClient: service.layer });

  assert.ok(app !== undefined, "the host stands");
  await vi.waitFor(() => {
    assert.ok(
      root.querySelector('main section[aria-label="Agent"]') !== null,
      "the panel opens on the Chief of Staff's page",
    );
    assert.match(root.textContent ?? "", /Chief of Staff/u, "its row heads the sidebar");
  });
  assert.equal(root.querySelector("section.ui-auth-card"), null, "no sign-in is drawn");
});
