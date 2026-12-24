// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { neverBusyAct } from "../../confirm-state.js";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { KeptPane } from "../kept-pane/kept-pane.js";
import {
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  useConfirmDialog,
} from "./confirm-dialog.js";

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

function Asked({
  subjectKey,
  question = QUESTION,
}: {
  subjectKey?: string;
  question?: DialogQuestion;
}): React.JSX.Element {
  const confirm = useConfirmDialog(
    { subject: true, subjectKey, surfaceOpen: true },
    neverBusyAct(() => undefined),
    () => NO_FAILURE,
  );

  ask = confirm.ask;

  return createElement(ConfirmDialog, { open: true, confirm, question });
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
  expect(dialogOpen()).toBe(true);

  draw(false);
  draw(true);
  expect(dialogOpen()).toBe(false);
});

test("a confirm asked about one subject closes when its surface moves to another, and stays closed on the way back", () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));

  const draw = (subjectKey: string) =>
    act(() => root?.render(createElement(Asked, { subjectKey })));

  draw("task-a");
  act(() => ask?.());
  expect(dialogOpen()).toBe(true);

  draw("task-b");
  expect(dialogOpen()).toBe(false);

  draw("task-a");
  expect(dialogOpen()).toBe(false);
});

test("a question naming a workspace masks the name in its title and its button in session replay", () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));

  const question = {
    ...QUESTION,
    title: "Leave Acme?",
    verb: "Leave Acme",
    titleReplayMasked: true,
    verbReplayMasked: true,
  };

  act(() => root?.render(createElement(Asked, { question })));
  act(() => ask?.());

  const dialog = document.querySelector('[role="alertdialog"], [role="dialog"]');
  expect(dialog?.textContent).toContain("Leave Acme");

  for (const masked of dialog?.querySelectorAll(`.${REPLAY_PRIVATE}`) ?? []) masked.remove();
  expect(dialog?.textContent).toContain("Cancel");
  expect(dialog?.textContent).not.toContain("Acme");
});
