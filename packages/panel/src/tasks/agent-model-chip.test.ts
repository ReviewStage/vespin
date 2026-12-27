// @vitest-environment jsdom

import assert from "node:assert/strict";
import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { AGENT_PAYER, type AgentPayer } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  type CatalogModel,
  MODEL_PROVIDER,
  type ModelChoice,
  type ModelProvider,
} from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { signedInAs, stateWith } from "../testing/app-state.js";
import { withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { inShown, inShownWorkspace } from "../testing/shown-workspace.js";
import { AgentModelChip } from "./agent-model-chip.js";

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };

const PLAN = {
  position: 0,
  hint: "…41d0",
  addedAt: 0,
  statusAt: 0,
  status: PROVIDER_KEY_STATUS.VERIFIED,
  forAgents: true,
} as const;

const CLAUDE_PLAN: SubscriptionKeySummary = {
  ...PLAN,
  id: "plan-claude",
  label: "Claude Max",
  provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  usageWindows: [{ usedPercent: 12, windowMins: 300 }],
};

const CODEX_PLAN: SubscriptionKeySummary = {
  ...PLAN,
  id: "plan-codex",
  label: "ChatGPT Pro",
  provider: PROVIDER_KEY_PROVIDER.OPENAI,
  kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
  usageWindows: [{ usedPercent: 73, windowMins: 300 }],
};

let root: Root | undefined;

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

beforeEach(() => {
  fakeAppPlatform(QUIET_PANEL);
  installScrollIntoView();
  holdPlans(CLAUDE_PLAN, CODEX_PLAN);
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

function openedOn(model: string, payer: AgentPayer) {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() =>
    root?.render(
      withQueryClient(
        inShownWorkspace(
          createElement(AgentModelChip, {
            model: {
              choice: { model, effort: "high" },
              note: undefined,
              choose: () => undefined,
              runtime: RUNNER_HARNESS.CODEX,
            },
            models: [],
            modelsFailed: false,
            readModels: () => undefined,
            usage: undefined,
            payer,
            payerSubscriptionId: CODEX_PLAN.id,
          }),
        ),
      ),
    ),
  );
  act(() => host.querySelector("button")?.click());

  return {
    words: document.body.textContent,
    marks: [...document.body.querySelectorAll("[data-provider]")].map((mark) =>
      mark.getAttribute("data-provider"),
    ),
  };
}

test("a Codex agent's menu shows the Codex plan that pays for it", () => {
  const menu = openedOn("openai/gpt-5.6", AGENT_PAYER.CHATGPT_SUBSCRIPTION);

  expect(menu.marks).toEqual([MODEL_PROVIDER.OPENAI]);
  expect(menu.words).toContain("Your Codex plan (ChatGPT Pro)");
  expect(menu.words).toContain("73%");
});

test.each([AGENT_PAYER.CHATGPT_SUBSCRIPTION, AGENT_PAYER.API_KEY])(
  "a model picked on another provider moves the logo, plan, and usage together off %s before a send",
  (payer) => {
    const menu = openedOn("anthropic/claude-opus-5.6", payer);

    expect(menu.marks).toEqual([MODEL_PROVIDER.ANTHROPIC]);
    expect(menu.words).toContain("Your Claude plan (Claude Max)");
    expect(menu.words).toContain("12%");
    expect(menu.words).not.toContain("Codex");
    expect(menu.words).not.toContain("Manage usage");
  },
);

test("a Mac's sign-in still pays once another provider's model is picked", () => {
  const menu = openedOn("anthropic/claude-opus-5.6", AGENT_PAYER.MAC_SIGN_IN);

  expect(menu.words).toContain("Your Mac's sign-in");
});

test("a plan stopped at the member's cap is passed over for the next one that can pay", () => {
  const stopped = { ...CLAUDE_PLAN, id: "plan-stopped", label: "Claude Team", stopAtPercent: 10 };
  holdPlans(stopped, { ...CLAUDE_PLAN, position: 1 }, CODEX_PLAN);

  const menu = openedOn("anthropic/claude-opus-5.6", AGENT_PAYER.CHATGPT_SUBSCRIPTION);

  expect(menu.words).toContain("Your Claude plan (Claude Max)");
});

const listed = (id: string, name: string, provider: ModelProvider, featured = false) => ({
  id,
  name,
  provider,
  featured,
  efforts: ["low", "high"],
});

const CATALOG: readonly CatalogModel[] = [
  listed("anthropic/claude-opus-5.6", "Claude Opus 5.6", MODEL_PROVIDER.ANTHROPIC, true),
  listed("anthropic/claude-opus-5.6-fast", "Claude Opus 5.6 Fast", MODEL_PROVIDER.ANTHROPIC),
  listed("google/gemini-4-neon", "Gemini 4 Neon", MODEL_PROVIDER.GOOGLE, true),
  listed("google/gemini-4-carbon", "Gemini 4 Carbon", MODEL_PROVIDER.GOOGLE),
];

function options(label: string): (string | null)[] {
  return [
    ...document.querySelectorAll(`[role="listbox"][aria-label="${label}"] [role="option"]`),
  ].map((option) => option.textContent);
}

function openedPicker(): ModelChoice[] {
  const chosen: ModelChoice[] = [];
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() =>
    root?.render(
      withQueryClient(
        inShownWorkspace(
          createElement(AgentModelChip, {
            model: {
              choice: { model: "anthropic/claude-opus-5.6", effort: "high" },
              note: undefined,
              choose: (choice) => chosen.push(choice),
            },
            models: CATALOG,
            modelsFailed: false,
            readModels: () => undefined,
            usage: undefined,
          }),
        ),
      ),
    ),
  );
  act(() => host.querySelector("button")?.click());

  return chosen;
}

test("the picker opens on the featured models, and a search reveals the rest", () => {
  const chosen = openedPicker();
  const field = document.querySelector<HTMLInputElement>('input[role="combobox"]');
  assert.ok(field !== null);

  expect(options("Model")).toEqual(["Opus 5.6High", "Gemini 4 Neon"]);

  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      field,
      "carbon",
    );
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });

  expect(options("Model")).toEqual(["Gemini 4 Carbon"]);

  act(() => {
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });

  expect(chosen).toEqual([expect.objectContaining({ model: "google/gemini-4-carbon" })]);
});

test("the picker's footer sets the effort and Fast without choosing a model", () => {
  const chosen = openedPicker();
  const effort = document.querySelector<HTMLElement>('button[aria-label="Effort"]');
  const fast = document.querySelector<HTMLElement>('[role="switch"][aria-label="Fast"]');
  assert.ok(effort !== null && fast !== null);

  act(() => fast.click());
  expect(chosen).toEqual([{ model: "anthropic/claude-opus-5.6-fast", effort: "high" }]);

  act(() => {
    effort.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
  });
  expect(chosen).toHaveLength(1);
  expect(options("Effort")).toHaveLength(2);

  act(() => document.querySelector<HTMLElement>('[role="option"][data-index="0"]')?.click());
  expect(chosen.at(-1)).toEqual({ model: "anthropic/claude-opus-5.6", effort: "low" });
});
