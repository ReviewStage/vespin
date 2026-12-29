// @vitest-environment jsdom

import { AGENT_PAYER, AGENT_RUNTIME, AGENT_STATUS } from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { Effect } from "effect";
import { act, type ComponentProps, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { SHELL_ROOM } from "../shell-room.js";
import { ShellRoomContext } from "../stage-room.js";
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

  expect(container.querySelector('[role="dialog"]')?.textContent).toMatch(
    /^Usage.*Your Claude plan.*Context 42% full.*This Manager's cost\$12\.40 at API prices$/u,
  );

  const masked = [...container.querySelectorAll('[role="dialog"] .ph-mask')].map(
    (each) => each.textContent,
  );

  expect(masked).toEqual(["Your Claude plan", "$12.40 at API prices"]);
});

test("Usage names the picked provider's plan before a send, not the last run's", () => {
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
  act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Usage"]')?.click());
  const panel = container.querySelector('[role="dialog"]');

  expect(panel?.querySelector("[data-provider]")?.getAttribute("data-provider")).toBe(
    MODEL_PROVIDER.ANTHROPIC,
  );
  expect(panel?.textContent).toContain("Your Claude plan");
  expect(panel?.textContent).not.toContain("Codex");
});

test("a phone's box rests on one line until its field is focused, and again once an empty box is pressed away from", () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      withQueryClient(
        createElement(ShellRoomContext, { value: SHELL_ROOM.NARROW }, createElement(Composer)),
      ),
    ),
  );

  const resting = () => container.querySelector(".prompt-input")?.hasAttribute("data-resting");

  const field = composerEditor(container);

  const press = (target: HTMLElement | null) =>
    act(() => {
      target?.dispatchEvent(new Event("pointerdown", { bubbles: true }));

      const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      target?.dispatchEvent(down);

      if (!down.defaultPrevented) field.blur();
      target?.click();
    });

  expect(resting()).toBe(true);

  act(() => field.focus());
  expect(resting()).toBe(false);

  act(() => {
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  expect(resting()).toBe(false);

  press(container.querySelector('button[aria-label="Attach files"]'));
  expect(resting()).toBe(false);
  expect(document.activeElement).toBe(field);

  const question = document.body.appendChild(document.createElement("div"));
  question.setAttribute("role", "alertdialog");
  press(question);
  expect(resting()).toBe(false);

  press(document.body);
  expect(resting()).toBe(true);

  typeInComposer(container, "Hold");
  press(document.body);
  expect(resting()).toBe(false);
});

test("a phone's box draws Call where Send goes until words are typed, and holds its machine and usage in +", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      withQueryClient(
        createElement(
          ShellRoomContext,
          { value: SHELL_ROOM.NARROW },
          createElement(Composer, {
            idle: createElement("button", { type: "button", "aria-label": "Call" }),
            toolRows: [{ label: "Machine", onSelect: () => undefined }],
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
    ),
  );

  const controls = () =>
    [...container.querySelectorAll("form button")].map((each) => each.getAttribute("aria-label"));

  expect(controls()).toEqual(["Add files and more", "Dictate", "Call"]);

  act(() => {
    composerEditor(container).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
  });
  expect(ghostText(container)).toBe(SUGGESTION.text);

  typeInComposer(container, "Hold");
  expect(controls()).toEqual(["Add files and more", "Dictate", "Send"]);

  await act(async () => {
    container.querySelector<HTMLButtonElement>('button[aria-label="Add files and more"]')?.click();
  });

  const row = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((each) =>
      each.textContent?.includes(label),
    );

  expect(row("Machine")).toBeDefined();

  await act(async () => row("Usage")?.click());
  expect(document.body.textContent).toContain("Context 42% full");
});
