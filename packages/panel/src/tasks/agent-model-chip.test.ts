// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import {
  AGENT_PAYER,
  AGENT_RUNTIME,
  type AgentPayer,
  type AgentRuntime,
  type AgentUsage,
} from "@repo/features/agent-wire";
import { type CatalogModel, MODEL_PROVIDER, type ModelChoice } from "@repo/features/models-wire";
import { relayout } from "@repo/ui/testing/resize-observer";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { fakeAppPlatform } from "../testing/app-platform.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { useAgentPermissionMode } from "./agent-approvals.js";
import { AgentModelChip } from "./agent-model-chip.js";

/**
 * agent-model-chip.test.ts -- the chip's model menu stands still while it is
 * open: turning Fast on widens the chip leftward from its fixed trailing
 * edge, and the menu hung from that edge neither jumps on the frame the
 * chip widens nor once the resize is measured. On an agent that runs on
 * Claude Code it offers Claude models alone, with Fast and no Context row,
 * on Codex GPT models alone with neither, the list `list_models` answers
 * for the same catalog (`coder-agent-tools.test.ts`), while the menu of an
 * agent on the retired runtime offers all of it. A model whose plan runs no fast mode draws no Fast.
 * A Codex agent's menu ends on the ChatGPT plan that pays and a link to
 * manage its usage; no other agent's says what pays. An automation's chip
 * says a choice nothing of the reader's pays for cannot run; a running
 * agent's never does. A chip handed the agent's permission mode names it
 * off Full access and offers the modes from its menu's Permissions row,
 * which stands while the catalog could not be read too; a Cursor agent's
 * offers no Ask for approval.
 */

const MODELS: readonly CatalogModel[] = [
  {
    id: "anthropic/claude-opus-5.5",
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "high"],
  },
  {
    id: "anthropic/claude-opus-5.5-fast",
    name: "Claude Opus 5.5 (Fast)",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "high"],
  },
];

/** The chip's trailing edge on the composer's foot, which the controls after it hold still. */
const CHIP_RIGHT = 900;

/** The chip's width as its words draw it: wider once it says Fast. */
const CHIP_WIDTH = { STANDARD: 120, FAST: 160 } as const;

const MENU_HEIGHT = 300;

const roots: Root[] = [];

beforeEach(() => {
  installScrollIntoView();
  // The GPT model's row wears its harness's mark, an asset of the panel's.
  fakeAppPlatform({ assetBase: () => "https://app.test/" });
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function box(left: number, top: number, width: number, height: number): DOMRect {
  return DOMRect.fromRect({ x: left, y: top, width, height });
}

/**
 * Lays the composer's foot out as the window would, since jsdom lays out
 * nothing: the chip's box stands at a fixed trailing edge, as wide as its
 * words, and its menu's layer is as tall as a menu; the room is the window.
 */
function stageLayout(): void {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.classList.contains("agent-model-chip")) {
      const fast = this.querySelector(".model-label")?.textContent?.includes("Fast") ?? false;
      const width = fast ? CHIP_WIDTH.FAST : CHIP_WIDTH.STANDARD;

      return box(CHIP_RIGHT - width, 700, width, 24);
    }

    if (this.classList.contains("ui-anchored-popover")) return box(0, 0, 340, MENU_HEIGHT);

    return box(0, 0, 0, 0);
  });
}

/** The chip over a choice it changes at once, as `use-agent-model.ts` draws a pick before the service answers. */
function Owned(): React.JSX.Element {
  const [choice, setChoice] = useState<ModelChoice>({
    model: "anthropic/claude-opus-5.5",
    effort: "high",
  });

  return createElement(AgentModelChip, {
    model: { choice, note: undefined, choose: setChoice },
    models: MODELS,
    modelsFailed: false,
    readModels: () => undefined,
    usage: undefined,
  });
}

/** Where the open menu's left edge is drawn in the window: its layer's inset from whichever chip edge it is held by. */
function menuLeft(view: HTMLElement): number {
  const anchor = view.querySelector(".agent-model-chip");
  const layer = view.querySelector<HTMLElement>(".ui-anchored-popover");
  assert.ok(anchor !== null && layer !== null, "the menu is open over the chip");
  const chip = anchor.getBoundingClientRect();
  const width = Number.parseFloat(layer.style.width);

  if (layer.style.left !== "") return chip.left + Number.parseFloat(layer.style.left);
  assert.notEqual(layer.style.right, "", "the layer is placed by one of the chip's edges");

  return chip.right - Number.parseFloat(layer.style.right) - width;
}

test("turning Fast on in the chip's menu leaves the menu where it stood", () => {
  stageLayout();
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(Owned))));

  const chip = view.querySelector<HTMLButtonElement>(".agent-model-chip button");
  assert.ok(chip);
  act(() => chip.click());
  const opened = menuLeft(view);
  assert.equal(opened, CHIP_RIGHT - 340, "the menu opens from the chip's trailing edge");

  const fast = view.querySelector<HTMLButtonElement>('[role="switch"]');
  assert.ok(fast, "the menu offers Fast");
  act(() => fast.click());
  assert.equal(fast.getAttribute("aria-checked"), "true", "Fast is on");
  assert.match(chip.textContent ?? "", /Fast/, "the chip says Fast, and is wider for it");
  assert.equal(menuLeft(view), opened, "the frame the chip widens on draws the menu in place");

  act(() => relayout());
  assert.equal(menuLeft(view), opened, "the measured resize keeps the menu in place");

  act(() => fast.click());
  act(() => relayout());
  assert.equal(menuLeft(view), opened, "turning Fast off again keeps it in place");
});

/** The catalog `coder-agent-tools.test.ts`'s runtime tests read: Opus with its fast version and two windows, Sonnet, and a GPT model with its fast and Ultrafast versions. */
const RUNTIME_MODELS: readonly CatalogModel[] = [
  {
    id: "anthropic/claude-opus-5.5",
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high", "max"],
    contextWindows: { standardTokens: 200_000, longTokens: 1_000_000 },
  },
  {
    id: "anthropic/claude-opus-5.5-fast",
    name: "Claude Opus 5.5 Fast",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["high"],
  },
  {
    id: "anthropic/claude-sonnet-5.5",
    name: "Claude Sonnet 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "high"],
  },
  {
    id: "openai/gpt-6.1-sol",
    name: "GPT-6.1 Sol",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "high"],
  },
  {
    id: "openai/gpt-6.1-sol-fast",
    name: "GPT-6.1 Sol Fast",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "high"],
  },
  {
    id: "openai/gpt-6.1-sol-ultrafast",
    name: "GPT-6.1 Sol (Ultrafast)",
    provider: MODEL_PROVIDER.OPENAI,
    efforts: ["low", "high"],
  },
];

type OpenMenuOnResult = {
  models: string[];
  foot: string;
  line: string;
  menu: Element;
};

/** The open menu of a chip on an agent on the runtime given: the models it lists, and its pinned rows. */
function openMenuOn(
  runtime: AgentRuntime | undefined,
  choice: ModelChoice = { model: "anthropic/claude-opus-5.5", effort: "high" },
  models: readonly CatalogModel[] = RUNTIME_MODELS,
  usage: AgentUsage | undefined = undefined,
  payer: AgentPayer | undefined = undefined,
): OpenMenuOnResult {
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(AgentModelChip, {
          model: {
            choice,
            note: undefined,
            choose: () => undefined,
            runtime,
          },
          models,
          modelsFailed: false,
          readModels: () => undefined,
          usage,
          payer,
        }),
      ),
    ),
  );
  const chip = view.querySelector<HTMLButtonElement>(".agent-model-chip button");
  assert.ok(chip);
  act(() => chip.click());
  const menu = view.querySelector('[role="dialog"]');
  assert.ok(menu, "the menu is open");
  const foot = menu.querySelector(".ui-searchable-menu-foot")?.textContent ?? "";
  const line = menu.querySelector(".ui-searchable-menu-last-line")?.textContent ?? "";

  const listed = [...menu.querySelectorAll('[role="listbox"] [role="option"]')].map(
    (row) => row.textContent ?? "",
  );

  return { models: listed, foot, line, menu };
}

test("on a Claude Code agent the menu offers Claude models alone with Fast and no Context row, on a Codex agent GPT models alone with neither but a Speed choice of Standard, Fast, and Ultrafast in Fast's place where its API key pays, while on an agent on the retired runtime it offers every model with both", () => {
  const claudeCode = openMenuOn(AGENT_RUNTIME.CLAUDE_CODE);
  const codex = openMenuOn(AGENT_RUNTIME.CODEX);

  const codexOnApiKey = openMenuOn(
    AGENT_RUNTIME.CODEX,
    { model: "openai/gpt-6.1-sol", effort: "high" },
    RUNTIME_MODELS,
    undefined,
    AGENT_PAYER.API_KEY,
  );

  const retired = openMenuOn(undefined);

  assert.equal(claudeCode.models.length, 2, claudeCode.models.join(" | "));
  assert.match(claudeCode.models[0] ?? "", /Opus 5\.5/u);
  assert.match(claudeCode.models[1] ?? "", /Sonnet 5\.5/u);
  assert.match(claudeCode.foot, /Effort/u);
  assert.match(claudeCode.foot, /Fast/u);
  assert.doesNotMatch(claudeCode.foot, /Context/u);

  assert.equal(codex.models.length, 1, codex.models.join(" | "));
  assert.match(codex.models[0] ?? "", /GPT-6\.1 Sol/u);
  assert.doesNotMatch(codex.foot, /Fast|Speed|Context/u);

  assert.equal(codexOnApiKey.models.length, 1, codexOnApiKey.models.join(" | "));
  assert.match(codexOnApiKey.foot, /Speed\s*Standard/u);
  assert.doesNotMatch(codexOnApiKey.foot, /Fast|Context/u);

  assert.equal(retired.models.length, 3, retired.models.join(" | "));
  assert.match(retired.models[2] ?? "", /GPT-6\.1 Sol/u);
  assert.match(retired.foot, /Effort/u);
  assert.match(retired.foot, /Context/u);
  assert.match(retired.foot, /Fast/u);
});

test("a Codex agent's menu ends on \"Your Codex plan\" and Manage usage, before its first turn settles too, the link opening ChatGPT's usage settings, while a Claude Code agent's says its Claude plan and the menu of an agent on the retired runtime names no payer", () => {
  const opened: string[] = [];
  fakeAppPlatform({ assetBase: () => "https://app.test/", openWeb: (href) => opened.push(href) });

  const codex = openMenuOn(AGENT_RUNTIME.CODEX, {
    model: "openai/gpt-6.1-sol",
    effort: "low",
  });

  assert.equal(codex.line, "Your Codex planManage usage");
  const link = [...codex.menu.querySelectorAll("a")].find((a) => a.textContent === "Manage usage");
  assert.ok(link, "Manage usage is a link");
  act(() => link.click());
  assert.deepEqual(opened, ["https://chatgpt.com/settings/usage"]);

  assert.equal(openMenuOn(AGENT_RUNTIME.CLAUDE_CODE).line, "Your Claude plan");
  assert.equal(openMenuOn(undefined).line, "");
});

test("a Codex agent its OpenAI API key pays for names the key rather than a plan, before its first turn settles too, and what it has cost once one has", () => {
  const onKey = openMenuOn(
    AGENT_RUNTIME.CODEX,
    { model: "openai/gpt-6.1-sol", effort: "low" },
    RUNTIME_MODELS,
    { inputTokens: 1000, outputTokens: 200, costUsd: 0.42, payer: AGENT_PAYER.API_KEY },
  );

  assert.equal(onKey.line, "Your OpenAI API key · $0.42 so far");

  // Before its first turn settles, the payer the page names says the same.
  const first = openMenuOn(
    AGENT_RUNTIME.CODEX,
    { model: "openai/gpt-6.1-sol", effort: "low" },
    RUNTIME_MODELS,
    undefined,
    AGENT_PAYER.API_KEY,
  );

  assert.equal(first.line, "Your OpenAI API key");
});

test("an automation's chip, whose choice a new agent starts on, says a model nothing of the reader's pays for cannot run, while a running agent's chip says nothing of it", () => {
  const unconnected = MODELS.map((model) => ({ ...model, credentialMissing: true }));

  const footOf = (startsNew: boolean): string => {
    const view = document.createElement("div");
    document.body.append(view);
    const root = createRoot(view);
    roots.push(root);
    act(() =>
      root.render(
        withQueryClient(
          createElement(AgentModelChip, {
            model: {
              choice: { model: "anthropic/claude-opus-5.5", effort: "high" },
              note: undefined,
              choose: () => undefined,
            },
            models: unconnected,
            modelsFailed: false,
            readModels: () => undefined,
            usage: undefined,
            startsNew,
          }),
        ),
      ),
    );
    const chip = view.querySelector<HTMLButtonElement>(".agent-model-chip button");
    assert.ok(chip);
    act(() => chip.click());

    const foot = [
      ...view.querySelectorAll(".ui-searchable-menu-foot, .ui-searchable-menu-last-line"),
    ].map((block) => block.textContent ?? "");

    act(() => chip.click());

    return foot.join("");
  };

  assert.match(
    footOf(true),
    /Connect Claude.*Opus 5\.5 cannot run until you connect a Claude plan/u,
  );
  assert.doesNotMatch(footOf(false), /cannot run|Connect/u);
});

test("a chip handed the agent's permission mode names it off Full access, and its menu's Permissions row opens the modes under their question, a pick changing the agent's", () => {
  const chosen: string[] = [];
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(AgentModelChip, {
          model: {
            choice: { model: "anthropic/claude-opus-5.5", effort: "high" },
            note: undefined,
            choose: () => undefined,
            runtime: AGENT_RUNTIME.CLAUDE_CODE,
          },
          models: MODELS,
          modelsFailed: false,
          readModels: () => undefined,
          usage: undefined,
          permissions: {
            mode: "ask",
            modes: ["ask", "auto", "full_access"],
            applies: undefined,
            note: undefined,
            choose: (mode) => chosen.push(mode),
          },
        }),
      ),
    ),
  );

  const chip = view.querySelector<HTMLButtonElement>(".agent-model-chip button");
  assert.ok(chip);
  assert.match(chip.getAttribute("aria-label") ?? "", /Ask for approval$/u);
  act(() => chip.click());

  const permissions =
    [...document.querySelectorAll<HTMLElement>('[aria-haspopup="listbox"]')].find((row) =>
      row.textContent?.startsWith("Permissions"),
    ) ?? assert.fail("the menu offers Permissions");

  act(() => permissions.click());

  const modes =
    document.querySelector<HTMLElement>('[aria-label="Permissions"][role="listbox"]') ??
    assert.fail("Permissions opens its modes");

  assert.match(modes.textContent ?? "", /^How should actions be approved\?/u);

  const approve =
    [...modes.querySelectorAll<HTMLElement>('[role="option"]')].find((option) =>
      option.textContent?.startsWith("Approve for me"),
    ) ?? assert.fail("the modes offer Approve for me");

  act(() => approve.click());

  assert.deepEqual(chosen, ["auto"]);
});

test("a Cursor agent's Permissions offer Approve for me and Full access, never Ask for approval", () => {
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  roots.push(root);

  function CursorChip() {
    const permissions = useAgentPermissionMode({
      agent: { id: "agent-1", runtime: AGENT_RUNTIME.CURSOR },
      write: () => new Promise(() => undefined),
    });

    return createElement(AgentModelChip, {
      model: {
        choice: { model: "cursor/composer-2.5", effort: "default" },
        note: undefined,
        choose: () => undefined,
        runtime: AGENT_RUNTIME.CURSOR,
      },
      models: undefined,
      modelsFailed: true,
      readModels: () => undefined,
      usage: undefined,
      permissions,
    });
  }

  act(() => root.render(withQueryClient(createElement(CursorChip))));

  const chip = view.querySelector<HTMLButtonElement>(".agent-model-chip button");
  assert.ok(chip);
  act(() => chip.click());

  const permissions =
    [...document.querySelectorAll<HTMLElement>('[aria-haspopup="listbox"]')].find((row) =>
      row.textContent?.startsWith("Permissions"),
    ) ?? assert.fail("the menu offers Permissions");

  act(() => permissions.click());

  const modes =
    document.querySelector<HTMLElement>('[aria-label="Permissions"][role="listbox"]') ??
    assert.fail("Permissions opens its modes");

  const offered = [...modes.querySelectorAll<HTMLElement>('[role="option"]')].map(
    (option) => option.textContent ?? "",
  );

  assert.deepEqual(
    ["Ask for approval", "Approve for me", "Full access"].filter((label) =>
      offered.some((option) => option.startsWith(label)),
    ),
    ["Approve for me", "Full access"],
  );
});

test("the menu offers Permissions while the catalog could not be read, the one place the mode is changed", () => {
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(AgentModelChip, {
          model: {
            choice: { model: "anthropic/claude-opus-5.5", effort: "high" },
            note: undefined,
            choose: () => undefined,
            runtime: AGENT_RUNTIME.CLAUDE_CODE,
          },
          models: undefined,
          modelsFailed: true,
          readModels: () => undefined,
          usage: undefined,
          permissions: {
            mode: "full_access",
            modes: ["ask", "auto", "full_access"],
            applies: undefined,
            note: undefined,
            choose: () => undefined,
          },
        }),
      ),
    ),
  );

  const chip = view.querySelector<HTMLButtonElement>(".agent-model-chip button");
  assert.ok(chip);
  act(() => chip.click());
  assert.ok(
    [...document.querySelectorAll<HTMLElement>('[aria-haspopup="listbox"]')].some((row) =>
      row.textContent?.startsWith("Permissions"),
    ),
  );
});

test("a /model the box runs opens the model menu with its search focused, choosing nothing itself", () => {
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  roots.push(root);
  const chosen: ModelChoice[] = [];

  const render = (asked: number) =>
    act(() =>
      root.render(
        withQueryClient(
          createElement(AgentModelChip, {
            model: {
              choice: { model: "anthropic/claude-opus-5.5", effort: "high" },
              note: undefined,
              choose: (next) => chosen.push(next),
              runtime: AGENT_RUNTIME.CLAUDE_CODE,
            },
            models: RUNTIME_MODELS,
            modelsFailed: false,
            readModels: () => undefined,
            usage: undefined,
            asked,
          }),
        ),
      ),
    );

  render(0);
  assert.equal(view.querySelector('[role="dialog"]'), null);
  render(1);
  const menu = view.querySelector('[role="dialog"]');
  assert.ok(menu, "the menu is open");
  assert.equal(document.activeElement, menu.querySelector("input"));
  assert.deepEqual(chosen, []);
});

test("with the harness switch on, a Claude Code agent's menu offers Codex's models under Codex but none of a harness that takes no Ask, and a pick of one changes the agent as any pick does", () => {
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  roots.push(root);
  const chosen: ModelChoice[] = [];

  const cursor: CatalogModel = {
    id: "cursor/composer-3",
    name: "Composer 3",
    provider: MODEL_PROVIDER.CURSOR,
    efforts: ["high"],
  };

  act(() =>
    root.render(
      withQueryClient(
        createElement(AgentModelChip, {
          model: {
            choice: { model: "anthropic/claude-opus-5.5", effort: "high" },
            note: undefined,
            choose: (next) => chosen.push(next),
            runtime: AGENT_RUNTIME.CLAUDE_CODE,
            switchReach: { permissionMode: AGENT_PERMISSION_MODE.ASK, macProviders: undefined },
          },
          models: [...RUNTIME_MODELS, cursor],
          modelsFailed: false,
          readModels: () => undefined,
          usage: undefined,
        }),
      ),
    ),
  );
  const chip = view.querySelector<HTMLButtonElement>(".agent-model-chip button");
  assert.ok(chip);
  act(() => chip.click());
  const menu = view.querySelector('[role="dialog"]');
  assert.ok(menu, "the menu is open");

  const headings = [...menu.querySelectorAll('[role="listbox"] [role="group"]')].map((group) =>
    group.getAttribute("aria-label"),
  );

  const rows = [...menu.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')];
  assert.deepEqual(headings, ["Claude", "Codex"]);
  assert.equal(rows.length, 3, rows.map((row) => row.textContent).join(" | "));
  const gpt = rows.find((row) => /GPT-6\.1 Sol/u.test(row.textContent ?? ""));
  assert.ok(gpt, "Codex's model is offered");
  act(() => gpt.click());
  assert.deepEqual(chosen, [{ model: "openai/gpt-6.1-sol", effort: "high" }]);
});
