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
 * fails, and a press reads the status afresh before it opens Stripe,
 * since the failed read may have missed a card Checkout just saved, and
 * opens the page for the workspace pressed even once Settings has moved to
 * another, from a read of its own rather than one already out. Synthetic workspaces and amounts.
 */

const ACME: Workspace = {
  id: "workspace-acme",
  name: "Acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const GLOBEX: Workspace = { ...ACME, id: "workspace-globex", name: "Globex" };

const STATUS: BillingStatusAnswer = {
  live: true,
  setUp: false,
  blocked: false,
  usage: [{ kind: BILLING_USAGE_KIND.SANDBOX_SESSION, amountMicroUsd: 12_340_000 }],
  includedMicroUsd: 20_000_000,
  owedMicroUsd: 0,
};

/** How the test's service answers a status read other than at once with a status. */
const READ = { DOWN: "down", HELD: "held" } as const;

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

test("a press after a failed refresh opens Stripe for the workspace pressed, though Settings moved on", async () => {
  // Acme's service is down until the test answers its next read by hand; Globex has no card.
  let acmeDown = false;
  let answerAcme: (status: BillingStatusAnswer) => void = () => undefined;
  const sent: { readonly kind: string; readonly workspaceId: string }[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      // SAFETY: every act the billing page sends carries the workspace it is about.
      const { workspaceId } = request.payload as { readonly workspaceId: string };
      sent.push({ kind: request.kind, workspaceId });

      if (request.kind !== ACT_KIND.WORKSPACE_BILLING_STATUS) {
        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
      }

      if (workspaceId !== ACME.id)
        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: STATUS });

      if (acmeDown) {
        return Promise.resolve({
          status: FAKE_ANSWER.REFUSED,
          reason: "The service did not answer.",
        });
      }

      if (sent.filter((each) => each.workspaceId === ACME.id).length === 1) {
        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: STATUS });
      }

      return new Promise((resolve) => {
        answerAcme = (status) => resolve({ status: FAKE_ANSWER.DONE, value: status });
      });
    },
  });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  const show = (workspace: Workspace) =>
    act(() => root.render(withQueryClient(createElement(BillingPage, { workspace }))));

  show(ACME);
  await vi.waitFor(() => assert.match(container.textContent ?? "", /\$12\.34/));

  // Acme's read on regained focus fails.
  acmeDown = true;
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
  acmeDown = false;

  const setUp =
    [...container.querySelectorAll("button")].find(
      (each) => each.textContent === "Set up billing",
    ) ?? assert.fail("no Set up billing button");

  // Settings moves to Globex while Acme's read is out, and Acme's answers that its card is on file.
  act(() => setUp.click());
  show(GLOBEX);
  await vi.waitFor(() =>
    assert.equal(
      testQueryClientNow().getQueryState(billingStatusQuery(GLOBEX.id).queryKey)?.status,
      "success",
    ),
  );
  await act(async () => answerAcme({ ...STATUS, setUp: true }));
  await vi.waitFor(() =>
    assert.equal(
      sent.some((each) => each.kind !== ACT_KIND.WORKSPACE_BILLING_STATUS),
      true,
    ),
  );

  assert.deepEqual(
    sent.filter((each) => each.kind !== ACT_KIND.WORKSPACE_BILLING_STATUS),
    [{ kind: ACT_KIND.WORKSPACE_BILLING_PORTAL, workspaceId: ACME.id }],
  );
});

test("a press reads afresh rather than joining or trusting a read already out", async () => {
  // The service answers each status read as the test says: down, held by hand, or at once.
  let next: (typeof READ)[keyof typeof READ] | BillingStatusAnswer = STATUS;
  let answerHeld: (status: BillingStatusAnswer) => void = () => undefined;
  const sent: string[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request.kind);

      if (request.kind !== ACT_KIND.WORKSPACE_BILLING_STATUS) {
        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
      }

      if (next === READ.DOWN) {
        return Promise.resolve({
          status: FAKE_ANSWER.REFUSED,
          reason: "The service did not answer.",
        });
      }

      if (next === READ.HELD) {
        return new Promise((resolve) => {
          answerHeld = (status) => resolve({ status: FAKE_ANSWER.DONE, value: status });
        });
      }

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: next });
    },
  });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(BillingPage, { workspace: ACME }))));
  await vi.waitFor(() => assert.match(container.textContent ?? "", /\$12\.34/));

  // The read on regained focus fails, and the next one leaves before Checkout's card is recorded and is still out.
  next = READ.DOWN;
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
  next = READ.HELD;
  act(() => focusManager.setFocused(false));
  await act(async () => focusManager.setFocused(true));
  await vi.waitFor(() =>
    assert.equal(
      testQueryClientNow().getQueryState(billingStatusQuery(ACME.id).queryKey)?.fetchStatus,
      "fetching",
    ),
  );

  // The card is on file by the press, though the read still out says otherwise.
  next = { ...STATUS, setUp: true };
  const outBefore = answerHeld;

  const setUp =
    [...container.querySelectorAll("button")].find(
      (each) => each.textContent === "Set up billing",
    ) ?? assert.fail("no Set up billing button");

  act(() => setUp.click());
  await vi.waitFor(() =>
    assert.equal(
      sent.some((kind) => kind !== ACT_KIND.WORKSPACE_BILLING_STATUS),
      true,
    ),
  );

  assert.deepEqual(
    sent.filter((kind) => kind !== ACT_KIND.WORKSPACE_BILLING_STATUS),
    [ACT_KIND.WORKSPACE_BILLING_PORTAL],
  );

  // The read that was out answers last, saying no card, and a second press still reads afresh.
  await act(async () => outBefore(STATUS));
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  sent.length = 0;

  const again =
    [...container.querySelectorAll("button")].find(
      (each) => each.textContent === "Set up billing",
    ) ?? assert.fail("no Set up billing button");

  act(() => again.click());
  await vi.waitFor(() =>
    assert.deepEqual(sent, [ACT_KIND.WORKSPACE_BILLING_STATUS, ACT_KIND.WORKSPACE_BILLING_PORTAL]),
  );
});
