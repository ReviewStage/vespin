// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { BillingDailyUsageAnswer } from "@repo/features/billing-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { BillingPage } from "./billing-page.js";

/**
 * Settings › Billing over a bridge answering as the host would: a member
 * reads their own usage alone, from the usage the host holds, never the
 * status the service refuses them. Synthetic workspaces and amounts.
 */

const ACME: Workspace = {
  id: "workspace-acme",
  name: "Acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

test("a member reads their own rows alone, though the read holds every member's, and never asks for the status", async () => {
  const sent: string[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request.kind);

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
    },
  });

  // Every member's rows, as a read made while the reader still managed the workspace holds them.
  const usage: BillingDailyUsageAnswer = {
    live: true,
    month: "2026-11",
    months: ["2026-11"],
    generatedAt: Date.parse("2026-11-20T12:00:00Z"),
    days: [
      { day: "2026-11-02", userId: "user-maya", amountMicroUsd: 6_100_000 },
      { day: "2026-11-02", userId: "user-theo", amountMicroUsd: 1_000_000 },
      { day: "2026-11-09", userId: "user-theo", amountMicroUsd: 800_000 },
    ],
  };

  handState({}, { [LIVE_READ.WORKSPACE_BILLING_USAGE]: { [ACME.id]: { rows: usage } } });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const workspace: Workspace = { ...ACME, role: WORKSPACE_ROLE.MEMBER };
  act(() =>
    root.render(withQueryClient(createElement(BillingPage, { workspace, readerId: "user-theo" }))),
  );
  await vi.waitFor(() => assert.match(container.textContent ?? "", /Your usage.*\$1\.80/));

  assert.doesNotMatch(
    container.textContent ?? "",
    /Set up billing|Manage billing|Included|\$6\.10/,
  );
  assert.equal(sent.includes(ACT_KIND.WORKSPACE_BILLING_STATUS), false);
});
