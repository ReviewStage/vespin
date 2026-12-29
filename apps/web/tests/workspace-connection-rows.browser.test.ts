import "../src/app/app.css";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { WorkspaceConnectionGroup } from "@repo/panel/settings/workspace-integrations";
import { handState } from "@repo/panel/testing/app-state";
import { withQueryClient } from "@repo/panel/testing/copy-feedback";
import { SETTINGS_ROWS_LOOK, SettingsRowsLookProvider } from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

test("GitHub's Connect stays on its name's line on a narrow phone", () => {
  handState({}, { [LIVE_READ.WORKSPACE_INTEGRATIONS]: {} });
  const card = document.body.appendChild(document.createElement("div"));
  card.style.width = "272px";
  const root = createRoot(card);

  onTestFinished(() => {
    act(() => root.unmount());
    card.remove();
  });

  const workspace = {
    id: "workspace-acme",
    name: "Acme",
    role: WORKSPACE_ROLE.OWNER,
    github: null,
  };

  act(() =>
    root.render(
      withQueryClient(
        h(
          SettingsRowsLookProvider,
          { value: SETTINGS_ROWS_LOOK.PHONE },
          h(WorkspaceConnectionGroup, { workspace, provider: INTEGRATION_PROVIDER.GITHUB }),
        ),
      ),
    ),
  );

  const middle = (selector: string) => {
    const part = card.querySelector(selector) ?? expect.fail(`No ${selector} in the row.`);
    const { y, height } = part.getBoundingClientRect();

    return y + height / 2;
  };

  const name = middle(".ui-settings-row-label");
  expect(middle(".ui-settings-row-controls .ui-button")).toBeCloseTo(name, 0);
});
