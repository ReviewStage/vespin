// @vitest-environment jsdom

import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { AGENT_PAYER, type AgentPayer } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { type CatalogModel, MODEL_PROVIDER, type ModelChoice } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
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
  fakeActPort({});
  installScrollIntoView();
  holdPlans(CLAUDE_PLAN, CODEX_PLAN);
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

function drawnOn(
  model: string,
  payer: AgentPayer,
  models: readonly CatalogModel[] = [],
  choose: (choice: ModelChoice) => void = () => undefined,
): HTMLElement {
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
              choose,
              runtime: RUNNER_HARNESS.CODEX,
            },
            models,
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

  return host;
}

function openedOn(model: string, payer: AgentPayer, models: readonly CatalogModel[] = []) {
  const host = drawnOn(model, payer, models);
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

test("opening the menu reads the plans again, so its meters are not the ones read before the limit", async () => {
  fakeActPort({
    [ACT_KIND.PROVIDER_KEYS_RETRY]: async () => {
      holdPlans({ ...CODEX_PLAN, usageWindows: [{ usedPercent: 100, windowMins: 300 }] });
    },
  });

  openedOn("openai/gpt-5.6", AGENT_PAYER.CHATGPT_SUBSCRIPTION);

  await vi.waitFor(() => expect(document.body.textContent).toContain("100%"));
  expect(document.body.textContent).not.toContain("73%");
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

test.each([
  { model: "openai/gpt-6.3-astra", switches: ["Fast"] },
  { model: "openai/gpt-6-luna", switches: [] },
])("the menu offers Fast only on a model with a Fast version: $model", ({ model, switches }) => {
  const listed = (id: string): CatalogModel => ({
    id,
    name: id,
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["high"],
  });

  openedOn(model, AGENT_PAYER.API_KEY, [
    listed("openai/gpt-6.3-astra"),
    listed("openai/gpt-6.3-astra-fast"),
    listed("openai/gpt-6-luna"),
  ]);

  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(
    [...document.body.querySelectorAll('[role="switch"]')].map((each) => each.textContent),
  ).toEqual(switches);
});

test("effort is picked from its own menu beside the model's, and keeps the model", () => {
  const chosen: ModelChoice[] = [];

  const sol: CatalogModel = {
    id: "openai/gpt-6.1-sol",
    name: "GPT-6.1 Sol",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "high"],
  };

  const host = drawnOn(sol.id, AGENT_PAYER.CHATGPT_SUBSCRIPTION, [sol], (choice) =>
    chosen.push(choice),
  );

  const [model, effort] = host.querySelectorAll("button");
  act(() => effort?.click());
  const items = [...document.querySelectorAll<HTMLElement>('[role="menu"] button')];
  act(() => items.find((item) => item.textContent === "Low")?.click());

  expect(model?.textContent).toBe("GPT-6.1 Sol");
  expect(effort?.getAttribute("aria-label")).toBe("Effort: High");
  expect(items.map((item) => [item.textContent, item.getAttribute("aria-checked")])).toEqual([
    ["Low", "false"],
    ["High", "true"],
  ]);
  expect(chosen).toEqual([{ model: sol.id, effort: "low" }]);
});

test("one press on the model's trigger closes the effort menu and opens the model's", () => {
  const sol: CatalogModel = {
    id: "openai/gpt-6.1-sol",
    name: "GPT-6.1 Sol",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "high"],
  };

  const host = drawnOn(sol.id, AGENT_PAYER.CHATGPT_SUBSCRIPTION, [sol]);
  const [model, effort] = host.querySelectorAll("button");
  act(() => effort?.click());
  act(() => {
    model?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    model?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  });

  expect(effort?.getAttribute("aria-expanded")).toBe("false");
  expect(model?.getAttribute("aria-expanded")).toBe("true");
});
