import "../src/app/app.css";
import { CHOICE_BAR_LOOK, ChoiceBar } from "@repo/ui";
import { act, createElement as h, type ReactNode, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { page, userEvent } from "vitest/browser";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

function drawn() {
  const column = document.body.appendChild(document.createElement("div"));
  const root = createRoot(column);

  onTestFinished(() => {
    act(() => root.unmount());
    column.remove();
  });

  return {
    render: (children: ReactNode) => act(() => root.render(children)),
    lefts: () =>
      [...column.querySelectorAll("button")].map((each) => each.getBoundingClientRect().left),
    chosen: () => column.querySelector('[aria-checked="true"]')?.textContent,
  };
}

test("a drag from one option to another picks the one it ends on, moves no option, and is no second press", async () => {
  const picked: (string | undefined)[] = [];
  const bar = drawn();

  function Held() {
    const [value, setValue] = useState<string | undefined>("low");

    return h(ChoiceBar<string>, {
      label: "Effort",
      look: CHOICE_BAR_LOOK.SEGMENTED,
      items: ["low", "medium", "high"].map((each) => ({ value: each, label: each })),
      value,
      clearable: true,
      onChange: (next) => {
        picked.push(next);
        setValue(next);
      },
    });
  }

  bar.render(h(Held));
  await document.fonts.ready;
  const before = bar.lefts();
  const option = (name: string) => page.getByText(name, { exact: true });

  await userEvent.dragAndDrop(option("low"), option("high"));

  await expect.poll(bar.chosen).toBe("high");
  expect(picked).not.toContain(undefined);
  expect(bar.lefts()).toEqual(before);

  await userEvent.click(option("high"));
  await expect.poll(() => picked.at(-1)).toBeUndefined();
});

test("an option after a count that grows travels to its new place from its old one", async () => {
  const bar = drawn();

  const counted = (count: string) =>
    h(ChoiceBar<string>, {
      label: "Show",
      look: CHOICE_BAR_LOOK.SEGMENTED,
      items: [
        { value: "unread", label: "Unread", count },
        { value: "all", label: "All" },
      ],
      value: "unread",
      onChange: () => undefined,
    });

  bar.render(counted("9"));
  await document.fonts.ready;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const [, before = 0] = bar.lefts();

  bar.render(counted("1,284"));
  const motions = document.getAnimations();

  for (const each of motions) {
    each.pause();
    each.currentTime = 0;
  }

  const [, started = 0] = bar.lefts();
  expect(Math.abs(started - before)).toBeLessThan(1);

  for (const each of motions) each.play();

  await expect.poll(() => bar.lefts()[1]).toBeGreaterThan(before + 10);
});

test("an option moved by a removal stays where it settled when a count then changes", async () => {
  const bar = drawn();

  const shown = (count: string, values: readonly string[]) =>
    h(ChoiceBar<string>, {
      label: "Show",
      look: CHOICE_BAR_LOOK.SEGMENTED,
      items: values.map((value) => ({
        value,
        label: value,
        count: value === "unread" ? count : undefined,
      })),
      value: "unread",
      onChange: () => undefined,
    });

  bar.render(shown("3", ["unread", "needs you", "all"]));
  await document.fonts.ready;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

  bar.render(shown("3", ["unread", "all"]));
  await Promise.all(document.getAnimations().map((each) => each.finished));
  const settled = bar.lefts();

  bar.render(shown("4", ["unread", "all"]));
  expect(bar.lefts()).toEqual(settled);
});
