// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  type BillingDailyUsageAnswer,
  type BillingStatusAnswer,
  PRIVATE_WORK,
} from "@repo/features/billing-wire";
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
  await vi.waitFor(() => assert.match(container.textContent ?? "", /Your spend.*\$1\.80/));

  assert.doesNotMatch(
    container.textContent ?? "",
    /Set up billing|Manage billing|Included|\$6\.10/,
  );
  assert.equal(sent.includes(ACT_KIND.WORKSPACE_BILLING_STATUS), false);
});

test("private work reads as one plain row in Repositories and Top agents, naming only its payer", async () => {
  const spend = { amountMicroUsd: 900_000, sessions: 5, billedMinutes: 160 };

  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> =>
      Promise.resolve({
        status: FAKE_ANSWER.DONE,
        value:
          request.kind === ACT_KIND.WORKSPACE_BILLING_BREAKDOWN
            ? {
                month: "2026-11",
                repositories: [{ repository: "acme/secret", privateWork: true, ...spend }],
                agents: [
                  {
                    agentId: "private-work:user-theo",
                    title: "Secret launch",
                    taskId: null,
                    repository: null,
                    privateWork: true,
                    userId: "user-theo",
                    ...spend,
                  },
                ],
              }
            : undefined,
      }),
  });

  const usage: BillingDailyUsageAnswer = {
    live: true,
    month: "2026-11",
    months: ["2026-11"],
    generatedAt: Date.parse("2026-11-20T12:00:00Z"),
    days: [{ day: "2026-11-02", userId: "user-theo", amountMicroUsd: 900_000 }],
  };

  const status: BillingStatusAnswer = {
    live: true,
    setUp: true,
    blocked: false,
    usage: [],
    includedMicroUsd: 10_000_000,
    owedMicroUsd: 0,
  };

  const theo = {
    userId: "user-theo",
    name: "Theo Lindqvist",
    email: "theo@example.com",
    role: WORKSPACE_ROLE.MEMBER,
  };

  handState(
    {},
    {
      [LIVE_READ.WORKSPACE_BILLING]: { [ACME.id]: { rows: status } },
      [LIVE_READ.WORKSPACE_BILLING_USAGE]: { [ACME.id]: { rows: usage } },
      [LIVE_READ.WORKSPACE_MEMBERS]: { [ACME.id]: { rows: { members: [theo] } } },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(createElement(BillingPage, { workspace: ACME, readerId: "user-maya" })),
    ),
  );

  const rows = await vi.waitFor(() => {
    const found = [...container.querySelectorAll<HTMLElement>(".ph-mask")].flatMap((each) =>
      each.textContent === PRIVATE_WORK ? [each.closest<HTMLElement>(".ui-settings-row")] : [],
    );

    assert.equal(found.length, 2);

    return found;
  });

  const [repository, agent] = rows;
  assert.ok(repository?.querySelector(".lucide-lock"));
  assert.match(agent?.textContent ?? "", /Theo Lindqvist · 5 sessions · 160 min/);
  assert.doesNotMatch(
    container.innerHTML,
    /No repository|private-work:|Secret launch|acme\/secret/,
  );

  for (const row of rows) assert.equal(row?.querySelector("a, button, img"), null);
});
