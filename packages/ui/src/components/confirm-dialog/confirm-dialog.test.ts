// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test } from "vitest";
import { neverBusyAct } from "../../confirm-state.js";
import { KeptPane } from "../kept-pane/kept-pane.js";
import { CONFIRM_LOSS, ConfirmDialog, useConfirmDialog } from "./confirm-dialog.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const QUESTION = {
  title: "Delete this agent?",
  verb: "Delete",
  running: "Deleting",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
};

const NO_FAILURE = {
  shown: () => undefined,
  hidden: () => undefined,
  copy: () => Promise.resolve(),
};

let root: Root | undefined;

let ask: (() => void) | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  ask = undefined;
  document.body.replaceChildren();
});

function Asked({ subjectKey }: { subjectKey?: string }): React.JSX.Element {
  const confirm = useConfirmDialog(
    { subject: true, subjectKey, surfaceOpen: true },
    neverBusyAct(() => undefined),
    () => NO_FAILURE,
  );

  ask = confirm.ask;

  return createElement(ConfirmDialog, { open: true, confirm, question: QUESTION });
}

function dialogOpen(): boolean {
  return document.querySelector('[role="alertdialog"], [role="dialog"]') !== null;
}

test("a confirm asked on a kept page closes when the page is hidden and stays closed when it is shown again", () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));

  const draw = (shown: boolean) =>
    act(() => root?.render(createElement(KeptPane, { shown, children: createElement(Asked) })));

  draw(true);
  act(() => ask?.());
  assert.equal(dialogOpen(), true);

  draw(false);
  draw(true);
  assert.equal(dialogOpen(), false);
});

test("a confirm asked about one subject closes when its surface moves to another, and stays closed on the way back", () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));

  const draw = (subjectKey: string) =>
    act(() => root?.render(createElement(Asked, { subjectKey })));

  draw("task-a");
  act(() => ask?.());
  assert.equal(dialogOpen(), true);

  draw("task-b");
  assert.equal(dialogOpen(), false);

  draw("task-a");
  assert.equal(dialogOpen(), false);
});
