// @vitest-environment jsdom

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
  press(SETTINGS_VIEW.PREFERENCES);
  const { href } = window.history.location;
  act(() => window.history.replace(href, { step: { place: routedPlace(href), index: 2 } }));
  press(SETTINGS_VIEW.PREFERENCES);
  assert.deepEqual(window.addresses(), ["/app", "/app/settings", "/app/settings/preferences"]);

  act(() => window.history.back());
  assert.equal(route?.view, SETTINGS_VIEW.ACCOUNT);
  act(() => root.unmount());
});
