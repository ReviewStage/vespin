// @vitest-environment jsdom

import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import type { ShownFailureReport } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import "../query-client.js";
import { installShownFailureReporter } from "../failure-report.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { standingToastWords } from "../testing/toast.js";
import { ToastHost } from "../toast-host.js";
import { HostsSection } from "./hosts-section.js";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

test("an error thrown while turning on this Mac reaches the failure report as its cause", async () => {
  const unreached = new Error("Could not connect. Check your internet connection.");
  handState(
    {},
    {
      account: {
        status: ACCOUNT_STATUS.SIGNED_IN,
        id: "user-1",
        email: "ada@example.com",
        name: "Ada",
        provider: ACCOUNT_PROVIDER.GITHUB,
      },
      [LIVE_READ.HOSTS]: {
        "user-1": { rows: { hosts: [], installScriptUrl: "https://example.com/install.sh" } },
      },
      [LIVE_READ.THIS_MAC_HOST]: { "user-1": { rows: { deviceId: "mac-1", enrolled: false } } },
    },
  );
  fakeActPort({ [ACT_KIND.HOSTS_THIS_MAC_SET]: () => Promise.reject(unreached) });

  const reports: ShownFailureReport[] = [];

  const uninstall = installShownFailureReporter((report) => {
    reports.push(report);

    return undefined;
  }, testQueryClientNow());

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(
          Fragment,
          null,
          createElement(HostsSection, { signedIn: true }),
          createElement(ToastHost),
        ),
      ),
    ),
  );

  await vi.waitFor(() => expect(container.textContent).toContain("This Mac"));

  const toggle = await vi.waitFor(
    () => container.querySelector<HTMLElement>('[role="switch"]') ?? expect.fail("a switch stands"),
  );

  act(() => toggle.click());

  await vi.waitFor(() => expect(reports).toHaveLength(1));
  expect(reports[0]?.cause).toBeInstanceOf(Error);
  uninstall();
  expect(standingToastWords()).toEqual(["Couldn't turn on this Mac."]);
});
