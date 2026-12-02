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
 * fails, and Set up billing waits for a read that succeeds, since the
 * failed one may have missed a card Checkout just saved. Synthetic
 * workspace and amounts.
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

test("billing already drawn stays drawn, its setup held, when the read on regained focus fails", async () => {
  let readFails = false;
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> =>
      Promise.resolve(
        request.kind === ACT_KIND.WORKSPACE_BILLING_STATUS && !readFails
          ? { status: FAKE_ANSWER.DONE, value: STATUS }
          : { status: FAKE_ANSWER.REFUSED, reason: "The service did not answer." },
      ),
  });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(BillingPage, { workspace: ACME }))));
  await vi.waitFor(() => assert.match(container.textContent ?? "", /\$12\.34/));

  // The window loses focus, the read starts failing, and the window regains focus.
  readFails = true;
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

  const setUp =
    [...container.querySelectorAll("button")].find(
      (each) => each.textContent === "Set up billing",
    ) ?? assert.fail("no Set up billing button");

  assert.equal(setUp.disabled, true);
});
