// @vitest-environment jsdom

import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import { ACT_KIND } from "@repo/host/acts";
import { RUN_PROFILE } from "@repo/host/app-state";
import { FIXTURE_STAGE } from "@repo/host/fixture-stage";
import { APP_SETTING_DEFAULTS, seenIdsWith } from "@repo/settings";
import { mount } from "@repo/ui/testing/mount";
import { act, createElement } from "react";
import { expect, test, vi } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { fakeAppPlatform } from "../testing/app-platform.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { SidebarTip } from "./sidebar-tip.js";
import { TIP, TIP_ORDER } from "./tip-schedule.js";

test("the iPhone tip draws a QR code, opens TestFlight directly, and counts as tried", async () => {
  const opened: string[] = [];
  const counted: unknown[] = [];
  fakeActPort({ [ACT_KIND.SETTING_UPDATE]: () => new Promise(() => undefined) });
  fakeAppPlatform({
    openWeb: (url) => opened.push(url),
    recordSurfaceEvent: (name, properties) => counted.push({ name, properties }),
  });

  const tipsSeen = TIP_ORDER.filter((tip) => tip !== TIP.IPHONE).reduce<string | undefined>(
    seenIdsWith,
    undefined,
  );

  const element = withQueryClient(
    createElement(SidebarTip, { accountId: undefined, workspaceId: undefined, roomy: true }),
  );

  const state = stateWith({}, {});
  writeAppState({
    ...state,
    run: { ...state.run, profile: RUN_PROFILE.TASKS, fixtureStage: FIXTURE_STAGE.TIPS },
    settings: {
      stored: { ...APP_SETTING_DEFAULTS, tipsSeen },
      experiments: {},
      accountRead: true,
    },
  });

  const container = mount(element);

  const button = await vi.waitFor(() => {
    const found = [...container.querySelectorAll("button")].find(
      (each) => each.textContent === "Open TestFlight",
    );

    if (found === undefined) throw new Error("No Open TestFlight button");

    return found;
  }, 5000);

  expect(container.querySelector("svg > title")?.textContent).toBe("TestFlight QR code");

  act(() => button.click());

  expect(opened).toEqual(["https://testflight.apple.com/join/GFCeHZ9K"]);
  expect(counted).toContainEqual({
    name: PRODUCT_SURFACE_EVENT.TIP_STEP,
    properties: { tip: "iphone", tip_outcome: "tried" },
  });
});
