import "../src/app/app.css";
import {
  CHOICE_LOOK,
  CHOICE_SELECT,
  ChoiceList,
  type ChoiceListOpen,
  type ChoiceOption,
} from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const OPTIONS: readonly ChoiceOption<string>[] = [
  { value: "api", label: "api" },
  { value: "web", label: "web", locked: true },
  { value: "docs", label: "docs", disabled: true },
];

function drawnRows(
  props: Pick<ChoiceListOpen<string>, "nested" | "onChange"> &
    Partial<Pick<ChoiceListOpen<string>, "options">>,
) {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);

  onTestFinished(() => {
    act(() => root.unmount());
    box.remove();
  });
  act(() =>
    root.render(
      h(ChoiceList<string>, {
        legend: "Repositories",
        options: OPTIONS,
        value: ["web"],
        select: CHOICE_SELECT.MANY,
        look: CHOICE_LOOK.ROWS,
        ...props,
      }),
    ),
  );

  return [...box.querySelectorAll<HTMLElement>(".ui-choice-card")];
}

test("a locked row is grayed out and keeps its tick, where a disabled one only stops", () => {
  const onChange = vi.fn();
  const rows = drawnRows({ onChange });

  expect(rows.map((row) => Number(getComputedStyle(row).opacity) < 1)).toEqual([
    false,
    true,
    false,
  ]);

  const [open, locked] = rows.map((row) => row.querySelector("button"));

  act(() => locked?.click());
  expect(onChange).not.toHaveBeenCalled();
  expect(locked?.getAttribute("aria-checked")).toBe("true");

  act(() => open?.click());
  expect(onChange).toHaveBeenCalledExactlyOnceWith(["web", "api"]);
});

test("nested rows drop their dividers and the weight of their labels", () => {
  const drawn = (nested?: boolean) =>
    drawnRows({ nested, onChange: () => undefined }).map((row) => {
      const label = row.querySelector(".ui-choice-label") ?? row;

      return [getComputedStyle(row).borderTopWidth, getComputedStyle(label).fontWeight];
    });

  expect(drawn()).toEqual([
    ["0px", "500"],
    ["1px", "500"],
    ["1px", "500"],
  ]);
  expect(drawn(true)).toEqual([
    ["0px", "400"],
    ["0px", "400"],
    ["0px", "400"],
  ]);
});

test("a private row's lock follows its name and centers on the row, also when the name wraps", () => {
  const rows = drawnRows({
    onChange: () => undefined,
    options: [
      { value: "api", label: "api", privateLabel: "Private" },
      { value: "long", label: "long-name-".repeat(40), privateLabel: "Private" },
      { value: "web", label: "web" },
    ],
  });

  const [short, long, open] = rows.map((row) => ({
    row: row.querySelector("button")?.getBoundingClientRect() ?? new DOMRect(),
    lock: row.querySelector('[role="img"][aria-label="Private"]')?.getBoundingClientRect(),
  }));

  const offCenter = (drawn: typeof short) =>
    drawn?.lock === undefined
      ? undefined
      : Math.abs(drawn.lock.y + drawn.lock.height / 2 - (drawn.row.y + drawn.row.height / 2));

  expect(open?.lock).toBeUndefined();
  expect(long?.row.height).toBeGreaterThan((short?.row.height ?? 0) * 1.5);
  expect(offCenter(short)).toBeLessThan(0.6);
  expect(offCenter(long)).toBeLessThan(0.6);
  expect((short?.lock?.right ?? 0) - (short?.row.left ?? 0)).toBeLessThan(80);
});
