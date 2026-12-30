import "../src/app/app.css";
import { DISCLOSURE_SUMMARY, Disclosure, DisclosureSummary } from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { userEvent } from "vitest/browser";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

test("a block that folds lights the whole ground it is pressed on under a mouse, its lines still on the column's edge", async () => {
  const column = document.body.appendChild(document.createElement("div"));
  column.style.margin = "40px";
  const root = createRoot(column);

  onTestFinished(() => {
    act(() => root.unmount());
    column.remove();
  });

  act(() =>
    root.render(
      h(Disclosure, {
        children: h(DisclosureSummary, {
          look: DISCLOSURE_SUMMARY.BLOCK,
          children: h("div", { "data-lines": "" }, "Context 42% full"),
        }),
      }),
    ),
  );

  const summary = column.querySelector<HTMLElement>('[aria-expanded="false"]');
  const lines = column.querySelector<HTMLElement>("[data-lines]");

  if (summary === null || lines === null) throw new Error("The fold drew no summary");

  const ground = async () => {
    await Promise.all(summary.getAnimations().map((each) => each.finished));

    return getComputedStyle(summary).backgroundColor;
  };

  const rest = await ground();
  await userEvent.hover(summary);
  expect(await ground()).not.toBe(rest);

  const edges = summary.getBoundingClientRect();
  const drawn = lines.getBoundingClientRect();
  expect(drawn.left).toBe(column.getBoundingClientRect().left);
  expect(edges.left).toBeLessThan(drawn.left);
  expect(edges.right).toBeGreaterThan(drawn.right);
});
