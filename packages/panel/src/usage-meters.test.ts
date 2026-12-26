// @vitest-environment jsdom

import { SettingsRow } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { SettingsRowUsage } from "./usage-meters.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

test("a row describes itself with usage meters without invalid DOM nesting", () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  act(() =>
    root.render(
      createElement(SettingsRow, {
        label: "ChatGPT Plus",
        description: createElement(SettingsRowUsage, {
          rows: [{ label: "5h", usedPercent: 40 }],
        }),
      }),
    ),
  );

  expect(host.textContent).toContain("40%");
  expect(logged).not.toHaveBeenCalled();
});
