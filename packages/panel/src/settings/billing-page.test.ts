// @vitest-environment jsdom

import assert from "node:assert/strict";
import { BILLING_USAGE_KIND, type BillingStatusAnswer } from "@repo/features/billing-wire";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { focusManager } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { billingStatusQuery } from "../billing.js";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { BillingPage } from "./billing-page.js";

/**
 * Settings › Billing over a bridge answering as the host would: billing
 * already drawn stays drawn when the read the window's regained focus sends
 * fails, and a press then reads the status again before it opens Stripe,
 * since the failed read may have missed a card Checkout just saved.
 * Synthetic workspace and amounts.
 */

const ACME: Workspace = {
  id: "workspace-acme",
  name: "Acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const STATUS: BillingStatusAnswer = {
  live: true,
  setUp: false,
  blocked: false,
  usage: [{ kind: BILLING_USAGE_KIND.SANDBOX_SESSION, amountMicroUsd: 12_340_000 }],
  includedMicroUsd: 20_000_000,
  owedMicroUsd: 0,
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  focusManager.setFocused(undefined);
});

test("a press after a failed refresh reads the status again before opening Stripe", async () => {
  // The service answers the status as the test sets it, and nothing at all while it is down.
  let answered: BillingStatusAnswer | undefined = STATUS;
  const sent: string[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request.kind);

      if (request.kind !== ACT_KIND.WORKSPACE_BILLING_STATUS) {
        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
      }

      return Promise.resolve(
        answered === undefined
          ? { status: FAKE_ANSWER.REFUSED, reason: "The service did not answer." }
          : { status: FAKE_ANSWER.DONE, value: answered },
      );
    },
  });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(BillingPage, { workspace: ACME }))));
  await vi.waitFor(() => assert.match(container.textContent ?? "", /\$12\.34/));

  // The service goes down while the window is away, and the read on its return fails.
  answered = undefined;
  act(() => focusManager.setFocused(false));
  await act(async () => focusManager.setFocused(true));
  await vi.waitFor(() =>
    assert.equal(
      testQueryClientNow().getQueryState(billingStatusQuery(ACME.id).queryKey)?.status,
      "error",
    ),
  );
  // Note that Query notifies its observers on a timer, so the page draws the failed read a macrotask later.
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

  assert.match(container.textContent ?? "", /\$12\.34/);
  assert.doesNotMatch(container.textContent ?? "", /Billing could not be read/);

  // The service is back, and Checkout saved the card while the page could not read it.
  answered = { ...STATUS, setUp: true };
  sent.length = 0;

  const setUp =
    [...container.querySelectorAll("button")].find(
      (each) => each.textContent === "Set up billing",
    ) ?? assert.fail("no Set up billing button");

  act(() => setUp.click());
  await vi.waitFor(() => assert.equal(sent.includes(ACT_KIND.WORKSPACE_BILLING_PORTAL), true));
  assert.deepEqual(sent, [ACT_KIND.WORKSPACE_BILLING_STATUS, ACT_KIND.WORKSPACE_BILLING_PORTAL]);
});
