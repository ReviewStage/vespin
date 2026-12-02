// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test } from "vitest";

import { descriptionEditor } from "../description-editor/index.js";
import { installEditorLayout, QUIET_COMPOSER } from "../testing/composer.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { outboxed, resetOutbox, unsendOutbox, useOutbox } from "../testing/outbox.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { onSideBundles, standInBundles } from "../testing/side-bundles.js";
import { AgentComposer } from "./agent-composer.js";
import { useAgentComposer } from "./use-agent-composer.js";

beforeEach(resetOutbox);

const roots: Root[] = [];

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function Box(): ReactNode {
  const composer = useAgentComposer({
    sending: useOutbox("agent-1"),
    unsend: unsendOutbox,
    agentId: "agent-1",
    taskId: "plan-1",
    messages: [],
    send: outboxed(() => new Promise(() => undefined)),
  });

  return createElement(AgentComposer, { ...QUIET_COMPOSER, composer });
}

test("a box whose editor bundle could not be loaded says so beside Retry and stays inert, and Retry mounts the editor once the bundle lands", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  let failed = false;

  const bundles = standInBundles({
    descriptionEditor: () => {
      if (failed) return Promise.resolve(descriptionEditor);
      failed = true;

      return Promise.reject(new Error("The chunk could not be loaded."));
    },
  });

  await act(async () => root.render(withQueryClient(onSideBundles(bundles, createElement(Box)))));
  await settleQueries();

  const note = container.querySelector(".ui-composer-foot-note");
  assert.equal(note?.textContent, "The message box could not be loaded.Retry");
  assert.equal(container.querySelector(".agent-composer-input")?.getAttribute("aria-busy"), "true");

  await act(async () => note?.querySelector("button")?.click());
  await settleQueries();

  assert.equal(container.querySelector(".ui-composer-foot-note"), null, "the note is gone");
  assert.notEqual(
    container.querySelector(".agent-composer-input")?.getAttribute("aria-busy"),
    "true",
    "the field takes words",
  );
});
