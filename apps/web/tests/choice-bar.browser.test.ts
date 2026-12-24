import "../src/app/app.css";
import { CHOICE_BAR_FOLD, CHOICE_BAR_LOOK, CheckIcon, ChoiceBar } from "@repo/ui";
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
    widths: () =>
      [...column.querySelectorAll("button")].map((each) => each.getBoundingClientRect().width),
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

test("tabs that fold their names to fit settle at every width, the chosen name last to go", async () => {
  const bar = drawn();
  const names = ["Conversation", "Checks", "Chapters", "Files changed", "Commits"];
  const named: number[] = [];
  const NAMELESS_WIDTH = 64;

  for (let width = 720; width >= 160; width -= 7) {
    bar.render(
      h(
        "div",
        { style: { display: "flex", width } },
        h(ChoiceBar<string>, {
          label: "Pull request",
          look: CHOICE_BAR_LOOK.UNDERLINE,
          fold: CHOICE_BAR_FOLD.CHOSEN_LAST,
          items: names.map((each) => ({
            value: each,
            label: each,
            icon: h(CheckIcon),
            count: "12",
          })),
          value: "Checks",
          onChange: () => undefined,
        }),
      ),
    );

    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    named.push(bar.widths().filter((each) => each > NAMELESS_WIDTH).length);
  }

  expect([...new Set(named)]).toEqual([names.length, 1, 0]);
});
