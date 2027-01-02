// @vitest-environment jsdom

import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { AGENT_PAYER, type AgentPayer, type AgentRuntime } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { type CatalogModel, MODEL_PROVIDER } from "@repo/features/models-wire";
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

function openedOn(
  model: string,
  payer: AgentPayer,
  models: readonly CatalogModel[] = [],
  activeModel?: string,
  runtime: AgentRuntime = RUNNER_HARNESS.CODEX,
) {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() =>
    root?.render(
      withQueryClient(
        inShownWorkspace(
          createElement(AgentModelChip, {
            model: {
              choice: { model, effort: "high" },
              activeModel,
              note: undefined,
              choose: () => undefined,
              runtime,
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

  expect(document.body.textContent).toContain("Effort");
  expect(
    [...document.body.querySelectorAll('[role="switch"]')].map((each) => each.textContent),
  ).toEqual(switches);
});

test("closing the menu returns focus to its chip, and focus leaving for elsewhere closes it and stays there", () => {
  openedOn("openai/gpt-5.6", AGENT_PAYER.API_KEY);
  const chip = document.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]');
  const elsewhere = document.body.appendChild(document.createElement("button"));
  const expanded = () => chip?.getAttribute("aria-expanded");

  expect(expanded()).toBe("true");
  act(() => chip?.focus());
  expect(expanded()).toBe("true");
  act(() => chip?.click());
  expect(expanded()).toBe("false");

  act(() => chip?.click());
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  expect(expanded()).toBe("false");
  expect(document.activeElement).toBe(chip);

  act(() => chip?.click());
  expect(document.activeElement).not.toBe(chip);
  act(() => elsewhere.focus());
  expect(expanded()).toBe("false");
  expect(document.activeElement).toBe(elsewhere);
});

test.each([
  { activeModel: undefined, chip: "GPT-6.3 Astra High", noted: false },
  { activeModel: "openai/gpt-6-luna", chip: "GPT-6 Luna High", noted: true },
])(
  "the chip names the model it runs on, and the menu keeps the chosen one checked: $chip",
  ({ activeModel, chip, noted }) => {
    const menuNote = "Not in your plan. Running on GPT-6 Luna for now.";

    const hint =
      "Running on GPT-6 Luna while your plan excludes GPT-6.3 Astra. Switches back automatically.";

    const listed = (id: string, name: string): CatalogModel => ({
      id,
      name,
      provider: MODEL_PROVIDER.OPENAI,
      featured: true,
      efforts: ["high"],
    });

    const menu = openedOn(
      "openai/gpt-6.3-astra",
      AGENT_PAYER.CHATGPT_SUBSCRIPTION,
      [listed("openai/gpt-6.3-astra", "GPT-6.3 Astra"), listed("openai/gpt-6-luna", "GPT-6 Luna")],
      activeModel,
    );

    const trigger = document.body.querySelector("button");

    expect(trigger?.getAttribute("aria-label")).toBe(chip);
    expect(trigger?.textContent).toBe(chip);
    expect(trigger?.querySelectorAll(".bg-attention")).toHaveLength(noted ? 1 : 0);
    const checked = document.body.querySelector('[role="option"][aria-current="true"]');
    expect(checked?.textContent).toBe(`GPT-6.3 Astra${noted ? menuNote : ""}High`);

    const dotted = [...document.body.querySelectorAll('[role="option"]')].filter(
      (row) => row.querySelector(".bg-attention") !== null,
    );

    expect(dotted.map((row) => row.textContent)).toEqual(noted ? [checked?.textContent] : []);
    expect(menu.words).toContain("Your Codex plan (ChatGPT Pro)");
    expect(menu.words).toContain("73%");

    const described = trigger?.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe(noted ? hint : undefined);
  },
);

test("a fallback chip names no effort until the models are read", () => {
  openedOn("openai/gpt-6.3-astra", AGENT_PAYER.API_KEY, [], "openai/gpt-6-luna");

  const label = document.body.querySelector("button")?.getAttribute("aria-label");

  expect(label).toMatch(/luna$/iu);
});

test("a saved model the plan leaves off the list keeps its checked row and note", () => {
  openedOn(
    "google/gemini-4-neon",
    AGENT_PAYER.GEMINI_SUBSCRIPTION,
    [
      {
        id: "google/gemini-4-hydrogen",
        name: "Gemini 4 Hydrogen",
        provider: MODEL_PROVIDER.GOOGLE,
        featured: true,
        efforts: ["high"],
      },
    ],
    "google/gemini-4-hydrogen",
    RUNNER_HARNESS.GEMINI,
  );

  const search = document.body.querySelector("input");

  if (search === null) throw new Error("The menu drew no search field");

  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      search,
      "google",
    );
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });

  const rows = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')];

  expect(rows.map((row) => [row.textContent, row.getAttribute("aria-current")])).toEqual([
    ["Gemini 4 NeonNot in your plan. Running on Gemini 4 Hydrogen for now.High", "true"],
    ["Gemini 4 Hydrogen", null],
  ]);

  act(() => rows[0]?.click());
  expect(document.body.querySelector("button")?.getAttribute("aria-expanded")).toBe("false");
});
