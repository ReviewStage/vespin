// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { test } from "vitest";
import { MessageNotSent } from "./message-not-sent.js";

/**
 * message-not-sent.test.ts -- the line under a message that did not go says
 * so in words and offers its acts as presses beside them, or, with none to
 * offer, says why.
 */

test("a message that did not go says Not sent and offers its acts in words, or says why where it offers none", async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const holder = document.createElement("div");
  document.body.append(holder);
  const root = createRoot(holder);
  const pressed: string[] = [];

  await act(() =>
    root.render(
      createElement(MessageNotSent, {
        label: "Not sent",
        reason: "No answer came back.",
        acts: [
          { label: "Retry", onPress: () => pressed.push("Retry") },
          { label: "Delete", onPress: () => pressed.push("Delete") },
        ],
        failure: undefined,
      }),
    ),
  );

  assert.match(holder.textContent ?? "", /^Not sent/u);
  const presses = [...holder.querySelectorAll("button")];
  assert.deepEqual(
    presses.map((press) => press.textContent),
    ["Retry", "Delete"],
  );
  await act(() => {
    for (const press of presses) press.click();
  });
  assert.deepEqual(pressed, ["Retry", "Delete"]);

  await act(() =>
    root.render(
      createElement(MessageNotSent, {
        label: "Not sent",
        reason: "This agent's session ended.",
        acts: [],
        failure: undefined,
      }),
    ),
  );

  assert.equal(holder.querySelector("button"), null);
  assert.match(holder.textContent ?? "", /This agent's session ended\./u);

  await act(() => root.unmount());
  holder.remove();
});
