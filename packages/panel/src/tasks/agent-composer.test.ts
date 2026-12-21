// @vitest-environment jsdom

import { AGENT_STATUS } from "@repo/features/agent-wire";
import { Effect } from "effect";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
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

function Composer(): React.JSX.Element {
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
