// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { ConfirmAct } from "@repo/ui/confirm-state";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { test } from "vitest";
import { ANSWER_ACCEPTED, sameAnswer, useConfirmAct } from "./confirm-act.js";

/**
 * A question over an act the host draws at once (Instant surfaces): it
 * goes as it is pressed rather than waiting on the service, and a refusal
 * the service answers later is said where the question says, since the
 * question has gone by then.
 */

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
      { send: () => mutation.mutateAsync(), answered: sameAnswer },
      { on: true, answered: (sent) => sent ?? ANSWER_ACCEPTED, said: (each) => said.push(each) },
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

test("a question drawn at once stays gone once pressed, though what said so went with the write", async () => {
  let answer: (result: ActionResult) => void = () => undefined;
  const service = new Promise<ActionResult>((resolve) => (answer = resolve));
  const said: ActionResult[] = [];
  let held: ConfirmAct | undefined;

  function Question({ on }: { on: boolean }) {
    const mutation = useMutation({ mutationFn: () => service });

    held = useConfirmAct(
      mutation,
      { send: () => mutation.mutateAsync(), answered: sameAnswer },
      { on, answered: (sent) => sent ?? ANSWER_ACCEPTED, said: (each) => said.push(each) },
    );

    return null;
  }

  const client = new QueryClient();
  const root = createRoot(document.createElement("div"));

  const draw = (on: boolean) =>
    root.render(createElement(QueryClientProvider, { client }, createElement(Question, { on })));

  act(() => draw(true));
  await act(async () => {
    await held?.run();
  });

  // The row the write took, and the workspace read off it, are gone.
  act(() => draw(false));

  assert.equal(held?.busy, false);
  assert.equal(held?.refused, undefined);

  await act(async () => {
    answer(REFUSED);
    await service;
  });

  assert.deepEqual(said, [REFUSED]);
  // Note that the refusal, already said, never comes back as the question's own.
  assert.equal(held?.refused, undefined);
  act(() => root.unmount());
});
