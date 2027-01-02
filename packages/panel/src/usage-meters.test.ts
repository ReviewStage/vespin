// @vitest-environment jsdom

import { USAGE_DISPLAY_MODE } from "@repo/features/usage-display";
import { appSettingsWire, settingsView } from "@repo/settings/testing";
import { SettingsRow } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { handState } from "./testing/app-state.js";
import { settle, withQueryClient } from "./testing/copy-feedback.js";
import { SettingsRowUsage, UsageMeters } from "./usage-meters.js";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

test("a row describes itself with usage meters without invalid DOM nesting", () => {
  handState({}, {});
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  act(() =>
    root.render(
      withQueryClient(
        createElement(SettingsRow, {
          label: "ChatGPT Plus",
          description: createElement(SettingsRowUsage, {
            rows: [{ label: "5h", usedPercent: 40 }],
          }),
        }),
      ),
    ),
  );

  expect(host.textContent).toContain("40%");
  expect(logged).not.toHaveBeenCalled();
});

test("meters drawn as what remains turn over the words, the bar, and the cap's mark", async () => {
  handState(
    {},
    { settings: appSettingsWire(settingsView({ usageDisplayMode: USAGE_DISPLAY_MODE.REMAINING })) },
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  act(() =>
    root.render(
      withQueryClient(
        createElement(UsageMeters, {
          rows: [{ label: "5h", usedPercent: 38, stopAtPercent: 80 }],
        }),
      ),
    ),
  );

  await settle();

  expect(host.textContent).toContain("62% left");
  expect(
    [...host.querySelectorAll<HTMLElement>("[data-slot=progress] [style]")].map((part) =>
      part.getAttribute("style"),
    ),
  ).toEqual([expect.stringContaining("left: 20%"), expect.stringContaining("width: 62%")]);
});
