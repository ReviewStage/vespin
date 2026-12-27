// @vitest-environment jsdom

import { AGENT_PAYER, AGENT_RUNTIME, AGENT_STATUS } from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { Effect } from "effect";
import { act, type ComponentProps, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import {
  composerEditor,
  editorBundleLanded,
  installEditorLayout,
  typeInComposer,
} from "../testing/composer.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { AgentComposer } from "./agent-composer.js";
import type { BoxWords } from "./box-words.js";
import type { AgentComposerControl } from "./use-agent-composer.js";

const SUGGESTION = { threadRoot: "message-root", text: "Ship it once CI is green" };

let root: Root | undefined;

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  fakeAppPlatform(QUIET_PANEL);
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

function heldWords(): BoxWords & { readonly set: (words: string) => void } {
  let words = "";
  const listeners = new Set<(words: string) => void>();

  return {
    get: () => words,
    subscribe: (listener) => {
      listeners.add(listener);

      return { unsubscribe: () => listeners.delete(listener) };
    },
    set: (next) => {
      words = next;

      for (const listener of listeners) listener(next);
    },
  };
}

function Composer(props: Partial<ComponentProps<typeof AgentComposer>>): React.JSX.Element {
  const [words] = useState(heldWords);

  const composer: AgentComposerControl = {
    held: { words, attachments: [] },
    updateHeld: (next) => {
      const moved = next({ text: words.get(), attachments: [] });

      if (moved !== undefined) words.set(moved.text);
    },
    sending: false,
    note: undefined,
    closed: undefined,
    send: () => undefined,
    retry: () => undefined,
    sent: [],
  };

  return createElement(AgentComposer, {
    agentId: "agent-manager",
    status: AGENT_STATUS.COMPLETED,
    composer,
    model: undefined,
    models: undefined,
    modelsFailed: false,
    readModels: () => undefined,
    usage: undefined,
    servers: undefined,
    onStop: () => Promise.resolve(false),
    followsUp: true,
    skills: undefined,
    suggestion: SUGGESTION,
    ...props,
  });
}

function ghostText(container: ParentNode): string | undefined {
  return container.querySelector(".agent-composer-suggestion")?.textContent ?? undefined;
}

test("the suggested reply comes back once the words typed over it are cleared", () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(withQueryClient(createElement(Composer))));

  expect(ghostText(container)).toBe(SUGGESTION.text);

  typeInComposer(container, "Hold");
  expect(ghostText(container)).toBeUndefined();

  const editor = composerEditor(container).editor;
  act(() => {
    editor?.commands.clearContent(true);
  });
  expect(ghostText(container)).toBe(SUGGESTION.text);
});

test("a thread's reply box, which offers no model, opens Usage on who pays, then context, then the Manager's cost", () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      withQueryClient(
        createElement(Composer, {
          payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
          usage: { inputTokens: 1, outputTokens: 1, costUsd: 12.4 },
          spender: { provider: MODEL_PROVIDER.ANTHROPIC, runtime: undefined, manager: true },
          context: {
            windowTokens: 200_000,
            compactionThresholdTokens: 160_000,
            inputTokens: 84_000,
            outputTokens: 1_240,
            estimated: { systemPromptTokens: 9_800, toolDefinitionTokens: 21_300 },
            measuredAt: 0,
          },
        }),
      ),
    ),
  );
  act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Usage"]')?.click());

  expect(document.querySelector('[role="dialog"]')?.textContent).toMatch(
    /^Your Claude plan.*Context 42% full.*This Manager's cost\$12\.40 at API prices$/u,
  );

  const masked = [...document.querySelectorAll('[role="dialog"] .ph-mask')].map(
    (each) => each.textContent,
  );

  expect(masked).toEqual(["Your Claude plan", "$12.40 at API prices"]);
});

test("hovering Usage names the picked provider's plan before a send, not the last run's", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      withQueryClient(
        createElement(Composer, {
          payer: AGENT_PAYER.CHATGPT_SUBSCRIPTION,
          spender: {
            provider: MODEL_PROVIDER.ANTHROPIC,
            runtime: AGENT_RUNTIME.CODEX,
            manager: false,
          },
          context: {
            windowTokens: 200_000,
            compactionThresholdTokens: 160_000,
            inputTokens: 84_000,
            outputTokens: 1_240,
            estimated: { systemPromptTokens: 9_800, toolDefinitionTokens: 21_300 },
            measuredAt: 0,
          },
        }),
      ),
    ),
  );
  const ring = container.querySelector('button[aria-label="Usage"]');
  ring?.dispatchEvent(new MouseEvent("mouseenter"));
  ring?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));

  const panel = await vi.waitFor(() => {
    const opened = document.querySelector('[role="dialog"]');
    expect(opened).not.toBeNull();

    return opened;
  });

  expect(panel?.querySelector("[data-provider]")?.getAttribute("data-provider")).toBe(
    MODEL_PROVIDER.ANTHROPIC,
  );
  expect(panel?.textContent).toContain("Your Claude plan");
  expect(panel?.textContent).not.toContain("Codex");
});
