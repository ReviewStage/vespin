// @vitest-environment jsdom

import assert from "node:assert/strict";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { CONFIRM_STAGE, type ConfirmAct, type HeldConfirm } from "@repo/ui/confirm-state";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import { act, createElement, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { ANSWER_ACCEPTED, firstRefusal, useConfirmAct, useConfirmAtOnce } from "./confirm-act.js";
import { withQueryClient } from "./testing/copy-feedback.js";
import { standingToastWords } from "./testing/toast.js";
import { ToastHost } from "./toast-host.js";

const REFUSED: ActionResult = { status: ACTION_RESULT_STATUS.REJECTED, reason: "Not yours." };

test("a question drawn at once goes as it is pressed, and says a later refusal once it lands", async () => {
  let answer: (result: ActionResult) => void = () => undefined;
  const service = new Promise<ActionResult>((resolve) => (answer = resolve));
  const said: ActionResult[] = [];
  let held: ConfirmAct | undefined;

  function Question() {
    const mutation = useMutation({ mutationFn: () => service });

    held = useConfirmAct(
      mutation,
      { send: () => mutation.mutateAsync() },
      { answered: (sent) => sent ?? ANSWER_ACCEPTED, said: (each) => said.push(each) },
    );

    return null;
  }

  const root = createRoot(document.createElement("div"));
  act(() =>
    root.render(
      createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Question)),
    ),
  );

  let ran = false;

  await act(async () => {
    await held?.run();
    ran = true;
  });

  assert.equal(ran, true);
  assert.equal(held?.busy, false);
  assert.deepEqual(said, []);

  await act(async () => {
    answer(REFUSED);
    await service;
  });

  assert.deepEqual(said, [REFUSED]);
  assert.equal(held?.refused, undefined);
  act(() => root.unmount());
});

test("a refusal the mutation answers shows in the question without being mapped", async () => {
  let held: ConfirmAct | undefined;

  function Question() {
    const mutation = useMutation({ mutationFn: () => Promise.resolve(REFUSED) });

    held = useConfirmAct(mutation, { send: () => mutation.mutateAsync() });

    return null;
  }

  const root = createRoot(document.createElement("div"));
  act(() =>
    root.render(
      createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Question)),
    ),
  );

  await act(async () => {
    await held?.run();
  });

  await act(() => vi.waitFor(() => expect(held?.refused).toEqual(REFUSED)));
  act(() => root.unmount());
});

test("a question confirmed at once closes as it is pressed, and toasts the first refusal once it lands", async () => {
  let answer: (results: readonly ActionResult[]) => void = () => undefined;
  const service = new Promise<readonly ActionResult[]>((resolve) => (answer = resolve));
  let held: HeldConfirm | undefined;

  function Question() {
    held = useConfirmAtOnce(
      { send: async () => firstRefusal(await service) },
      { surface: FAILURE_SURFACE.TASK_DELETE },
    );

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root.render(
      withQueryClient(
        createElement(Fragment, null, createElement(Question), createElement(ToastHost)),
      ),
    ),
  );

  act(() => held?.ask());
  assert.equal(held?.stage, CONFIRM_STAGE.ASKING);

  await act(async () => held?.run());

  assert.equal(held?.busy, false);
  assert.notEqual(held?.stage, CONFIRM_STAGE.ACTING);
  assert.deepEqual(standingToastWords(), []);

  await act(async () => {
    answer([ANSWER_ACCEPTED, REFUSED, { status: ACTION_RESULT_STATUS.REJECTED, reason: "Later." }]);
    await service;
  });

  await act(() => vi.waitFor(() => expect(standingToastWords()).toEqual(["Not yours."])));
  assert.equal(held?.rejection, undefined);
  act(() => root.unmount());
});

test("a question confirmed at once holds a refusal it knows before sending, and sends nothing", async () => {
  const sent = vi.fn(() => Promise.resolve(ANSWER_ACCEPTED));
  let held: HeldConfirm | undefined;

  function Question() {
    held = useConfirmAtOnce(
      { send: sent, refusedFirst: () => REFUSED },
      { surface: FAILURE_SURFACE.TASK_MOVE },
    );

    return null;
  }

  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Question)));

  act(() => held?.ask());
  await act(async () => held?.run());

  await act(() => vi.waitFor(() => expect(held?.rejection?.words).toBe("Not yours.")));
  expect(sent).not.toHaveBeenCalled();
  act(() => root.unmount());
});
