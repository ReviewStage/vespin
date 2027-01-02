// @vitest-environment jsdom

import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { usagePayingHarness } from "@repo/features/agent-runtime-models";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import { PLAN_LIMITS_LINK, type SettingsLink } from "@repo/settings/settings-views";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { OpenSettingsProvider } from "../open-settings.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { signedInAs, stateWith } from "../testing/app-state.js";
import { withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { inShown, inShownWorkspace } from "../testing/shown-workspace.js";
import { UsageHoldDock } from "./usage-hold.js";

const NOW = Date.parse("2026-12-07T15:00:00Z");
const RESETS_AT = NOW + 47 * 60_000;

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };
const PAYING_PLAN = "plan-paying";

function plan(id: string, position: number, stopAtPercent: number, usedPercent: number) {
  return {
    id,
    position,
    stopAtPercent,
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    hint: "…41d0",
    addedAt: NOW,
    statusAt: NOW,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    forAgents: true,
    usageWindows: [{ usedPercent, windowMins: 300, resetsAt: RESETS_AT }],
  } satisfies SubscriptionKeySummary;
}

function holdPlans(...subscriptions: readonly SubscriptionKeySummary[]): void {
  writeAppState(
    stateWith(
      {},
      {
        account: signedInAs(ACCOUNT).account,
        [LIVE_READ.PROVIDER_KEYS]: { [ACCOUNT.id]: inShown({ rows: { keys: [], subscriptions } }) },
      },
    ),
  );
}

const roots: Root[] = [];

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  fakeAppPlatform(QUIET_PANEL);
  fakeActPort({});
  holdPlans(plan("plan-first", 0, 50, 60), plan(PAYING_PLAN, 1, 80, 86));
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  vi.useRealTimers();
  document.body.replaceChildren();
});

function drawn(
  props: Partial<ComponentProps<typeof UsageHoldDock>>,
  openSettings: (link: SettingsLink) => void = () => undefined,
) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        inShownWorkspace(
          createElement(
            OpenSettingsProvider,
            { value: openSettings },
            createElement(UsageHoldDock, {
              hold: { resetsAt: RESETS_AT, onCap: true },
              own: true,
              harness: RUNNER_HARNESS.CLAUDE_CODE,
              subscriptionId: PAYING_PLAN,
              onSwitchModel: () => undefined,
              ...props,
            }),
          ),
        ),
      ),
    ),
  );
  const buttons = [...host.querySelectorAll("button")];

  return {
    words: host.textContent,
    actions: buttons.map((each) => each.textContent),
    press: (name: string) => act(() => buttons.find((each) => each.textContent === name)?.click()),
  };
}

test("an agent at the member's own cap says the paying plan's percent and when it resets, and offers the cap and the model", () => {
  const opened: (SettingsLink | "models")[] = [];

  const dock = drawn({ onSwitchModel: () => opened.push("models") }, (link) => opened.push(link));

  expect(dock.words).toContain("Claude at 80% cap. Resets ");
  expect(dock.actions).toEqual(["Adjust cap", "Switch model"]);

  dock.press("Adjust cap");
  expect(opened).toEqual([PLAN_LIMITS_LINK]);
  dock.press("Switch model");
  expect(opened).toEqual([PLAN_LIMITS_LINK, "models"]);
});

test("a provider's limit and a teammate's cap offer no cap to adjust", () => {
  const limit = drawn({
    hold: { resetsAt: RESETS_AT, onCap: false },
    harness: RUNNER_HARNESS.CODEX,
  });

  expect(limit.words).toContain("Codex at usage limit. Resets ");
  expect(limit.actions).toEqual(["Switch model"]);

  const teammates = drawn({ own: false });
  expect(teammates.words).toContain("Claude at usage cap. Resets ");
  expect(teammates.actions).toEqual(["Switch model"]);
  expect(drawn({ readOnly: true }).actions).toEqual(["Switch model"]);
});

test("a cap raised past the plan's usage is not named as the one holding the agent", () => {
  holdPlans(plan(PAYING_PLAN, 0, 95, 86));

  expect(drawn({}).words).toContain("Claude at usage cap. Resets ");
});

test("a hold reads the plans again as it lands, so a menu already open shows the usage that holds it", async () => {
  holdPlans(plan(PAYING_PLAN, 0, 80, 62));
  const answered = Promise.withResolvers<void>();

  const reread = vi.fn(async () => {
    await answered.promise;
    holdPlans(plan(PAYING_PLAN, 0, 80, 86));
  });

  fakeActPort({ [ACT_KIND.PROVIDER_KEYS_RETRY]: reread });

  const dock = drawn({});
  expect(dock.words).toContain("Claude at usage cap. Resets ");

  await act(async () => answered.resolve());
  await vi.waitFor(() => expect(document.body.textContent).toContain("Claude at 80% cap. Resets "));
  expect(reread).toHaveBeenCalledTimes(1);
});

test("the limit is the paying plan's, though another provider's model is already picked", () => {
  const picked = { model: "openai/gpt-5.6" };

  expect(usagePayingHarness(AGENT_PAYER.CLAUDE_SUBSCRIPTION, picked)).toBe(
    RUNNER_HARNESS.CLAUDE_CODE,
  );
});
