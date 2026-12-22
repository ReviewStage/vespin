// @vitest-environment jsdom

import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { UsageHoldDock, usagePayingHarness } from "./usage-hold.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse("2026-12-07T15:00:00Z");
const RESETS_AT = NOW + 47 * 60_000;

const roots: Root[] = [];

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  fakeAppPlatform(QUIET_PANEL);
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  vi.useRealTimers();
  document.body.replaceChildren();
});

function drawn(props: Partial<ComponentProps<typeof UsageHoldDock>>) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      createElement(UsageHoldDock, {
        hold: { resetsAt: RESETS_AT, onCap: true },
        own: true,
        harness: RUNNER_HARNESS.CLAUDE_CODE,
        onSwitchModel: () => undefined,
        onOpenPlans: () => undefined,
        ...props,
      }),
    ),
  );
  const buttons = [...host.querySelectorAll("button")];

  return {
    words: host.textContent,
    actions: buttons.map((each) => each.textContent),
    press: (name: string) => act(() => buttons.find((each) => each.textContent === name)?.click()),
  };
}

test("an agent at the member's own cap says so and when it resets, and offers the cap and the model", () => {
  const opened: (ModelProvider | "models" | undefined)[] = [];

  const dock = drawn({
    onOpenPlans: (provider) => opened.push(provider),
    onSwitchModel: () => opened.push("models"),
  });

  expect(dock.words).toContain("Claude is at the usage cap you set. Resets");
  expect(dock.words).toContain("in 47m");
  expect(dock.actions).toEqual(["Adjust usage cap", "Switch model"]);

  dock.press("Adjust usage cap");
  expect(opened).toEqual([MODEL_PROVIDER.ANTHROPIC]);
  dock.press("Switch model");
  expect(opened).toEqual([MODEL_PROVIDER.ANTHROPIC, "models"]);
});

test("a provider's limit and a teammate's cap offer no cap to adjust", () => {
  const limit = drawn({
    hold: { resetsAt: RESETS_AT, onCap: false },
    harness: RUNNER_HARNESS.CODEX,
  });

  expect(limit.words).toContain("Codex usage limit reached. Resets");
  expect(limit.actions).toEqual(["Switch model"]);

  const teammates = drawn({ own: false });
  expect(teammates.words).toContain("Claude is at its usage cap. Resets");
  expect(teammates.actions).toEqual(["Switch model"]);
});

test("the limit is the paying plan's, though another provider's model is already picked", () => {
  const picked = { model: "openai/gpt-5.6" };

  expect(usagePayingHarness(AGENT_PAYER.CLAUDE_SUBSCRIPTION, picked)).toBe(
    RUNNER_HARNESS.CLAUDE_CODE,
  );
});
