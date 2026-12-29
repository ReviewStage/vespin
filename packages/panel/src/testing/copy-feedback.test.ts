// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { settleQueries } from "./copy-feedback.js";

test.fails("a test still settling when its time runs out", { timeout: 50 }, async () => {
  for (;;) await settleQueries();
});

test("the test after one that timed out still renders", async () => {
  for (let round = 0; round < 10; round += 1) await settleQueries();
  const box = document.createElement("div");
  const root = createRoot(box);
  act(() => root.render(createElement("p", null, "Drawn")));
  expect(box.textContent).toBe("Drawn");
  act(() => root.unmount());
});
