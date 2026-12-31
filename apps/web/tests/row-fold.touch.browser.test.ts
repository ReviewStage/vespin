import { expect, test } from "vitest";
import { drawnFold, FOLD, FOLDING_ROWS, shows } from "./support/folding-row";

const TOUCH_TARGET = 44;

test.each(FOLDING_ROWS)(
  "under a finger, %s keeps its face and folds from after its time",
  (kind) => {
    expect(matchMedia("(hover: none)").matches).toBe(true);

    const { row, face, time, chevron, onOpenChange } = drawnFold(kind);
    const box = row.getBoundingClientRect();
    const mark = chevron.getBoundingClientRect();
    expect(shows(face)).toBe(true);
    expect(mark.left).toBeGreaterThan(time.getBoundingClientRect().right);
    expect(mark.right).toBeLessThan(box.right);

    const middle = mark.left + mark.width / 2;
    const reach = TOUCH_TARGET / 2 - 1;

    for (const x of [middle - reach, middle, Math.min(middle + reach, box.right - 1)]) {
      const hit = document.elementFromPoint(x, box.top + box.height / 2);
      expect(hit?.closest("button")?.getAttribute("aria-label")).toBe(FOLD);
    }

    chevron.closest("button")?.click();
    expect(onOpenChange).toHaveBeenCalledWith(true);
  },
);

test("under a finger, a list row's menu button opens to its very edge beside the chevron", () => {
  const { row } = drawnFold("a list row");
  const more = row.querySelector(".ui-list-row-more button");

  if (more === null) throw new Error("The menu button is not drawn");

  const box = more.getBoundingClientRect();
  const hit = document.elementFromPoint(box.right - 1, box.top + box.height / 2);
  expect(hit?.closest("button")).toBe(more);
});
