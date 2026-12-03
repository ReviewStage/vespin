// @vitest-environment jsdom

/**
 * settings-link.test.ts -- Back through Settings goes one page at a time: each
 * page turned is one entry of the window's history, the page already shown
 * pressed again, as ⌘K offers it over a narrow room's page, is none, and
 * going back to the entry Settings opened on shows the page it opened on.
 * Synthetic throughout.
 */

import assert from "node:assert/strict";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, test } from "vitest";
import { routedPlace } from "./places/window-steps.js";
import { type SettingsRoute, useSettingsRoute } from "./settings-link.js";
import { withQueryClient } from "./testing/copy-feedback.js";
import { windowRouter } from "./testing/window-router.js";

afterEach(() => {
  document.body.innerHTML = "";
});

test("Back from a page turned in Settings stands the page Settings opened on, one entry per page turned", () => {
  const window = windowRouter();
  let route: SettingsRoute | undefined;

  function Probe(): null {
    route = useSettingsRoute({ workspaces: [], listedId: undefined, narrow: true });

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(window.provide(withQueryClient(createElement(Probe)))));

  const press = (page: (typeof SETTINGS_VIEW)[keyof typeof SETTINGS_VIEW], listed?: true) =>
    act(() => route?.open(listed === true ? { page, listed } : { page }));

  press(SETTINGS_VIEW.ACCOUNT, true);
  press(SETTINGS_VIEW.APPEARANCE);
  // Note that the window writes its step into each entry it lands on, which no press names (`places/window-history.ts`).
  const { href } = window.history.location;
  act(() => window.history.replace(href, { step: { place: routedPlace(href), index: 2 } }));
  press(SETTINGS_VIEW.APPEARANCE);
  assert.deepEqual(window.addresses(), ["/app", "/app/settings", "/app/settings/appearance"]);

  act(() => window.history.back());
  assert.equal(route?.view, SETTINGS_VIEW.ACCOUNT);
  act(() => root.unmount());
});
