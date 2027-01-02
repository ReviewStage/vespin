// @vitest-environment jsdom

import { LIVE_READ } from "@repo/features/live-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeysAnswer,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { USAGE_DISPLAY_MODE } from "@repo/features/usage-display";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { handState, signedInAs, writeExperiments } from "../testing/app-state.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { inShown, inShownWorkspace, SHOWN_WORKSPACE } from "../testing/shown-workspace.js";
import { PlanLimitsSection } from "./plan-limits-section.js";

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };

const HOUR_MS = 60 * 60 * 1000;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

const metered = (id: string, more: Partial<SubscriptionKeySummary>): SubscriptionKeySummary => ({
  provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  id,
  position: 0,
  hint: "",
  addedAt: 1,
  status: PROVIDER_KEY_STATUS.VERIFIED,
  statusAt: 1,
  usageHeardAt: Date.now(),
  ...more,
});

async function drawPlans(subscriptions: readonly SubscriptionKeySummary[]) {
  const sent: AnyAct[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request);

      return new Promise(() => {});
    },
  });
  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: {
        [ACCOUNT.id]: inShown({ rows: { keys: [], subscriptions: [...subscriptions] } }),
      },
    },
  );

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(inShownWorkspace(createElement(PlanLimitsSection)))));
  await settle();

  return { container, sent };
}

const writes = (sent: readonly AnyAct[]) =>
  sent.flatMap((request) => (request.kind === ACT_KIND.SETTING_UPDATE ? [request.payload] : []));

test("every plan draws its limits and resets, and one refresh reads each that stands", async () => {
  const { container, sent } = await drawPlans([
    metered("claude", {
      usageWindows: [
        { usedPercent: 38, windowMins: 300, resetsAt: Date.now() + 2 * HOUR_MS + 30_000 },
      ],
    }),
    metered("codex", {
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
      usageWindows: [{ usedPercent: 61, windowMins: 7 * 24 * 60 }],
    }),
    metered("gemini", {
      provider: PROVIDER_KEY_PROVIDER.GOOGLE,
      kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
      status: PROVIDER_KEY_STATUS.INVALID,
      usageWindows: [{ usedPercent: 17, windowMins: 300 }],
    }),
  ]);

  expect(container.textContent).toContain("38%");
  expect(container.textContent).toContain("in 2h");
  expect(container.textContent).toContain("61%");
  expect(container.textContent).toContain("Sign-in expired");
  expect(container.textContent).not.toContain("17%");

  act(() => container.querySelector<HTMLElement>('button[aria-label="Refresh usage"]')?.click());
  await settle();

  expect(
    sent.flatMap((request) =>
      request.kind === ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE ? [request.payload] : [],
    ),
  ).toEqual([
    { subscriptionId: "claude", workspaceId: SHOWN_WORKSPACE },
    { subscriptionId: "codex", workspaceId: SHOWN_WORKSPACE },
  ]);
});

test("Remaining turns the meter and its cap's mark over, and both choices are saved", async () => {
  const { container, sent } = await drawPlans([
    metered("claude", { stopAtPercent: 80, usageWindows: [{ usedPercent: 38, windowMins: 300 }] }),
  ]);

  const remaining = [...container.querySelectorAll<HTMLElement>("[role=radio]")].find(
    (each) => each.textContent === "Remaining",
  );

  act(() => remaining?.click());
  await settle();

  expect(container.textContent).toContain("62% left");
  expect(
    [...container.querySelectorAll("[data-slot=progress] [style]")].map((part) =>
      part.getAttribute("style"),
    ),
  ).toEqual([expect.stringContaining("left: 20%"), expect.stringContaining("width: 62%")]);

  act(() => container.querySelector<HTMLElement>("[role=switch]")?.click());
  await settle();

  expect(writes(sent)).toEqual([
    { field: "usageDisplayMode", value: USAGE_DISPLAY_MODE.REMAINING },
    { field: "usageInSidebar", value: false },
  ]);
});

test("no connected plan says so and keeps the display choices", async () => {
  const { container } = await drawPlans([]);

  expect(container.textContent).toContain("No plans connected");
  expect(container.querySelector("[role=switch]")).not.toBeNull();
});

test("a plan whose usage was never read holds its place with a skeleton until the read is heard or ends without one", async () => {
  const plan = (id: string, position: number) => ({
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    id,
    position,
    label: id,
    hint: "",
    addedAt: 1,
    status: PROVIDER_KEY_STATUS.UNVERIFIED,
    statusAt: 1,
  });

  const heard = plan("Heard", 0);
  const failed = plan("Failed", 1);

  const down = { ...plan("Down", 2), status: PROVIDER_KEY_STATUS.INVALID };

  const limited = {
    ...plan("Limited", 3),
    status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
    limitResetsAt: Date.now() + 3_600_000,
  };

  const reads = new Map([
    [heard.id, Promise.withResolvers<FakeActAnswer>()],
    [failed.id, Promise.withResolvers<FakeActAnswer>()],
    [limited.id, Promise.withResolvers<FakeActAnswer>()],
  ]);

  const asked: string[] = [];

  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind !== ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE)
        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });

      const { subscriptionId } = request.payload;
      asked.push(subscriptionId);

      return (
        reads.get(subscriptionId)?.promise ??
        Promise.reject(new Error(`Unexpected usage read of ${subscriptionId}`))
      );
    },
  });

  const state = (subscriptions: NonNullable<ProviderKeysAnswer["subscriptions"]>) => ({
    account: signedInAs(ACCOUNT).account,
    [LIVE_READ.PROVIDER_KEYS]: {
      [ACCOUNT.id]: inShown({ rows: { keys: [], subscriptions } }),
    },
  });

  handState({}, state([heard, failed, down, limited]));

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(inShownWorkspace(createElement(PlanLimitsSection)))));

  const pending = () => container.querySelectorAll('[role="status"][aria-busy="true"]');

  await vi.waitFor(() => expect(pending()).toHaveLength(3));
  expect(asked.toSorted()).toEqual([failed.id, heard.id, limited.id]);
  expect(container.textContent).toContain("At its limit, back at");

  await act(async () => reads.get(limited.id)?.reject(new Error("unread")));
  await vi.waitFor(() => expect(pending()).toHaveLength(2));
  expect(container.textContent).toContain("At its limit, back at");
  expect(container.querySelectorAll('[role="progressbar"]')).toHaveLength(0);

  await act(async () => reads.get(failed.id)?.reject(new Error("unread")));
  await vi.waitFor(() => expect(pending()).toHaveLength(1));

  const answer = {
    keys: [],
    subscriptions: [
      { ...heard, usageWindows: [{ usedPercent: 38, windowMins: 300 }], usageHeardAt: Date.now() },
      failed,
      down,
      limited,
    ],
  };

  await act(async () => {
    writeExperiments({}, state(answer.subscriptions));
    reads.get(heard.id)?.resolve({ status: FAKE_ANSWER.DONE, value: answer });
  });
  await vi.waitFor(() => expect(container.textContent).toContain("38%"));
  expect(pending()).toHaveLength(0);
  expect(asked).toHaveLength(3);
});
