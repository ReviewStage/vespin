// @vitest-environment jsdom

import { ACT_KIND } from "@repo/host/acts";
import { APP_SETTING_DEFAULTS, HOST_CAPABILITY, NO_EXPERIMENTS } from "@repo/settings";
import { NOTIFICATIONS_STATUS, type NotificationsStatus } from "@repo/settings/settings-controls";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { SoundsSection } from "./sounds-section.js";

const STORED = { ...APP_SETTING_DEFAULTS, turnNotifications: false };

async function asksOnceTurnedOn(status: NotificationsStatus): Promise<number> {
  let asks = 0;
  onTestFinished(
    fakeAppPlatform({
      ...QUIET_PANEL,
      askForNotifications: () => {
        asks += 1;
      },
    }),
  );
  fakeActPort({
    [ACT_KIND.SETTING_UPDATE]: () =>
      Promise.resolve({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        settings: { stored: STORED, experiments: NO_EXPERIMENTS, accountRead: true },
      }),
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      withQueryClient(
        createElement(SoundsSection, {
          view: {
            settings: { ...STORED, experiments: NO_EXPERIMENTS },
            capabilities: [HOST_CAPABILITY.DESKTOP_APP],
            accountDrawn: true,
          },
          notifications: { status, packaged: true, onOpenSettings: () => undefined },
        }),
      ),
    ),
  );

  const toggle = container.querySelector<HTMLElement>(
    '[role="switch"][aria-label="Desktop notifications"]',
  );

  expect(toggle === null).toBe(false);
  await act(async () => toggle?.click());
  act(() => root.unmount());
  container.remove();

  return asks;
}

test("turning desktop notifications on asks the system, unless it already allows them", async () => {
  expect(await asksOnceTurnedOn(NOTIFICATIONS_STATUS.UNKNOWN)).toBe(1);
  expect(await asksOnceTurnedOn(NOTIFICATIONS_STATUS.OFF)).toBe(1);
  expect(await asksOnceTurnedOn(NOTIFICATIONS_STATUS.ON)).toBe(0);
});
