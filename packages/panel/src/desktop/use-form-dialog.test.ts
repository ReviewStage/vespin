// @vitest-environment jsdom

import { useConfirmDialog } from "@repo/ui";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { type FormDialog, useFormDialog } from "./use-form-dialog.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const NO_FAILURE = {
  shown: () => undefined,
  hidden: () => undefined,
  copy: () => Promise.resolve(),
};

let root: Root | undefined;

let form: FormDialog | undefined;

let ask: (() => void) | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  form = undefined;
  ask = undefined;
});

function Form({ subjectKey }: { subjectKey: string }): null {
  const confirm = useConfirmDialog(
    { subject: true, subjectKey, surfaceOpen: true },
    neverBusyAct(() => undefined),
    () => NO_FAILURE,
  );

  ask = confirm.ask;
  form = useFormDialog(confirm, true, subjectKey);

  return null;
}

test("a form still showing that it landed for one subject is closed for the next", async () => {
  root = createRoot(document.createElement("div"));

  const draw = (subjectKey: string) => act(() => root?.render(createElement(Form, { subjectKey })));

  draw("task-a");
  act(() => ask?.());
  await act(async () => form?.submit());
  expect(form?.act.landed).toBe(true);

  draw("task-b");
  expect(form?.open).toBe(false);
});
