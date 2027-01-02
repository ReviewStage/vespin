// @vitest-environment jsdom

import { LIVE_READ } from "@repo/features/live-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeysAnswer,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { type StoredUsagePreferences, USAGE_DISPLAY_MODE } from "@repo/features/usage-display";
import { ACT_KIND } from "@repo/host/acts";
import { appSettingsWire, settingsView } from "@repo/settings/testing";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { handState, signedInAs, writeExperiments } from "../testing/app-state.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { inShown, inShownWorkspace, SHOWN_WORKSPACE } from "../testing/shown-workspace.js";
import { standingToastWords } from "../testing/toast.js";
import { ToastHost } from "../toast-host.js";
import { PlanLimitsSection } from "./plan-limits-section.js";

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };

const HOUR_MS = 60 * 60 * 1000;

const ROW_HEIGHT = 20;

function requireElement<Element extends HTMLElement>(
  found: Element | null | undefined,
  label: string,
): Element {
  if (found === null || found === undefined) throw new Error(`Expected ${label}`);

  return found;
}

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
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

const unanswered = (): Promise<FakeActAnswer> => new Promise(() => {});

async function drawPlans(
  subscriptions: readonly SubscriptionKeySummary[],
  answer: () => Promise<FakeActAnswer> = unanswered,
) {
  const sent: AnyAct[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request);

      return answer();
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
  act(() =>
    root.render(
      withQueryClient(
        inShownWorkspace(
          createElement("div", null, createElement(PlanLimitsSection), createElement(ToastHost)),
        ),
      ),
    ),
  );
  await settle();

  return { container, sent };
}

const writes = (sent: readonly AnyAct[]) =>
  sent.flatMap((request) => (request.kind === ACT_KIND.SETTING_UPDATE ? [request.payload] : []));

test("every plan draws its limits and resets, and one refresh reads them all, an expired one included", async () => {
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
    { subscriptionId: "gemini", workspaceId: SHOWN_WORKSPACE },
  ]);
});

test.each([
  { beside: "a plan that stands", stands: true, told: "Usage refreshed" },
  { beside: "no other plan", stands: false, told: "Couldn't refresh usage." },
])("an expired plan's refused refresh beside $beside says $told", async ({ stands, told }) => {
  const windows = { usageWindows: [{ usedPercent: 38, windowMins: 300 }], usageHeardAt: 1 };
  const standing = metered("standing", windows);

  const expired = metered("expired", {
    ...windows,
    position: 1,
    status: PROVIDER_KEY_STATUS.INVALID,
  });

  const plans = stands ? [standing, expired] : [expired];

  const { container } = await drawPlans(plans, () =>
    Promise.resolve({
      status: FAKE_ANSWER.DONE,
      value: { keys: [], subscriptions: [{ ...standing, usageHeardAt: 2 }, expired] },
    }),
  );

  act(() => container.querySelector<HTMLElement>('button[aria-label="Refresh usage"]')?.click());

  await vi.waitFor(() => expect(standingToastWords()).toEqual([told]));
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

  expect(container.textContent).toContain("62%");
  expect(
    [...container.querySelectorAll("ol [data-slot=progress] [style]")].map((part) =>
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

test("a Codex plan takes a usage cap from its menu, and Enter saves the one typed", async () => {
  const { container, sent } = await drawPlans([
    metered("codex-plan", {
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
      hint: "dana@example.com",
    }),
  ]);

  const more = await vi.waitFor(() =>
    requireElement(
      container.querySelector<HTMLButtonElement>('button[aria-label="Codex plan actions"]'),
      "the Codex plan's menu",
    ),
  );

  act(() => more.click());

  const cap = await vi.waitFor(() =>
    requireElement(
      [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
        (each) => each.textContent === "Usage cap…",
      ),
      "Usage cap…",
    ),
  );

  act(() => cap.click());

  const toggle = await vi.waitFor(() =>
    requireElement(
      document.querySelector<HTMLElement>('[role="dialog"] [role="switch"]'),
      "Cap this plan",
    ),
  );

  act(() => toggle.click());

  const stopAt = await vi.waitFor(() =>
    requireElement(document.querySelector<HTMLInputElement>('[role="spinbutton"]'), "Stop at"),
  );

  act(() => {
    stopAt.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
  });
  expect(stopAt.value).toBe("90");

  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(stopAt, "63");
    stopAt.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => {
    stopAt.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  act(() => stopAt.form?.requestSubmit());

  await vi.waitFor(() =>
    expect(sent).toContainEqual({
      kind: ACT_KIND.SUBSCRIPTION_STOP_AT,
      payload: { subscriptionId: "codex-plan", stopAtPercent: 63, workspaceId: SHOWN_WORKSPACE },
    }),
  );
});

test("a plan at its cap says when it is back, and a Gemini plan offers no cap", async () => {
  const { container } = await drawPlans([
    metered("team", {
      label: "Team",
      stopAtPercent: 80,
      usageWindows: [{ usedPercent: 86, windowMins: 300, resetsAt: Date.now() + HOUR_MS }],
    }),
    metered("gemini", {
      provider: PROVIDER_KEY_PROVIDER.GOOGLE,
      kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
    }),
  ]);

  expect(container.textContent).toContain("Stopped at 80%, back at");
  expect(
    [...container.querySelectorAll('button[aria-label$=" actions"]')].map((each) =>
      each.getAttribute("aria-label"),
    ),
  ).toEqual(["Team actions"]);
});

test("a provider dragged by its grip carries all its plans and saves the order apart from billing", async () => {
  const { container, sent } = await drawPlans([
    metered("one", { label: "One" }),
    metered("two", { label: "Two", position: 1 }),
    metered("codex", {
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
      email: "dana@example.com",
    }),
  ]);

  const names = () =>
    [...container.querySelectorAll("ol > li")].map((item) =>
      [...item.querySelectorAll(".ui-settings-row-label")].map((label) => label.textContent),
    );

  expect(names()).toEqual([["One", "Two"], ["dana@example.com"]]);
  HTMLElement.prototype.setPointerCapture = () => undefined;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const at = this.tagName === "LI" ? [...(this.parentElement?.children ?? [])].indexOf(this) : 0;

    return new DOMRect(0, at * ROW_HEIGHT, 100, ROW_HEIGHT);
  });

  const pointer = (type: string, clientY: number) =>
    new MouseEvent(type, { bubbles: true, button: 0, clientX: 5, clientY });

  await act(async () => {
    container
      .querySelector("[data-settings-order-handle]")
      ?.dispatchEvent(pointer("pointerdown", 5));
    window.dispatchEvent(pointer("pointermove", ROW_HEIGHT + 5));
    window.dispatchEvent(pointer("pointerup", ROW_HEIGHT + 5));
  });
  await settle();

  expect(names()).toEqual([["dana@example.com"], ["One", "Two"]]);
  expect(writes(sent)).toEqual([
    {
      field: "usageProviderOrder",
      value: JSON.stringify(["openai", "anthropic", "google", "cursor"]),
    },
  ]);
  expect(sent.map(({ kind }) => kind)).not.toContain(ACT_KIND.SUBSCRIPTIONS_REORDER);
});

test("the sidebar preview follows the display choices, the order, and the pins, and cannot be pressed", async () => {
  const claude = metered("claude", { usageWindows: [{ usedPercent: 38, windowMins: 300 }] });

  const codex = metered("codex", {
    provider: PROVIDER_KEY_PROVIDER.OPENAI,
    kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
    usageWindows: [
      { usedPercent: 20, windowMins: 300 },
      { usedPercent: 61, windowMins: 7 * 24 * 60 },
    ],
  });

  const { container } = await drawPlans([claude, codex]);
  const preview = () => container.querySelector<HTMLElement>("[data-sidebar-preview]");

  const store = async (stored: StoredUsagePreferences) => {
    act(() =>
      writeExperiments(
        {},
        {
          account: signedInAs(ACCOUNT).account,
          settings: appSettingsWire(settingsView(stored)),
          [LIVE_READ.PROVIDER_KEYS]: {
            [ACCOUNT.id]: inShown({ rows: { keys: [], subscriptions: [claude, codex] } }),
          },
        },
      ),
    );
    await settle();
  };

  expect(container.textContent).toContain("Billing order is set in Settings › Agents.");
  expect(preview()?.hasAttribute("inert")).toBe(true);
  expect(preview()?.textContent).toBe("38% 5h20% 5h");

  await store({
    usageDisplayMode: USAGE_DISPLAY_MODE.REMAINING,
    usageProviderOrder: JSON.stringify(["openai", "anthropic"]),
  });
  expect(preview()?.textContent).toBe("80% 5h62% 5h");

  await store({ pinnedUsageWindows: JSON.stringify(["openai:10080"]) });
  expect(preview()?.textContent).toBe("61% wk");

  await store({ pinnedUsageWindows: JSON.stringify([]) });
  expect(preview()).toBeNull();
  expect(container.textContent).toContain("Nothing pinned");

  await store({ usageInSidebar: false });
  expect(preview()).toBeNull();
  expect(container.textContent).toContain("Hidden");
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
  expect(container.textContent).toContain("Couldn't refresh usage.");
  expect(container.textContent).not.toContain("No usage reported");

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
