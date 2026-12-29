// @vitest-environment jsdom

import { LIVE_READ } from "@repo/features/live-wire";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { fakeActPort, quietHold } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import { withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { CloudRepositoryPage } from "./cloud-setup-sections.js";

const WORKSPACE: Workspace = {
  id: "workspace-1",
  name: "Acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

test("a run action's Cancel and Save follow its command editor, out of the row's head", async () => {
  fakeActPort({ [ACT_KIND.WORKSPACE_SANDBOX_SETUP_FOLLOW]: quietHold });
  writeAppState({
    ...signedInAs({ id: "user-ada", email: "ada@example.com", name: "Ada" }),
    [LIVE_READ.WORKSPACE_SANDBOX_SETUP]: {
      [WORKSPACE.id]: { rows: { install: null, setups: [], archives: [], runActions: [] } },
    },
  });
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);

  onTestFinished(() => {
    act(() => root.unmount());
    page.remove();
  });

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(CloudRepositoryPage, { workspace: WORKSPACE, repository: "acme/app" }),
      ),
    ),
  );

  const button = (name: string) =>
    [...page.querySelectorAll("button")].find((each) => each.textContent === name);

  await act(async () => button("Add action")?.click());

  const order = [...page.querySelectorAll('textarea[aria-label="Command"], button')].flatMap(
    (each) => each.getAttribute("aria-label") ?? (each.textContent || []),
  );

  expect(order.slice(-3)).toEqual(["Command", "Cancel", "Save"]);
});
