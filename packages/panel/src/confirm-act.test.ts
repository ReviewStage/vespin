// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { ConfirmAct } from "@repo/ui/confirm-state";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { ANSWER_ACCEPTED, useConfirmAct } from "./confirm-act.js";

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
