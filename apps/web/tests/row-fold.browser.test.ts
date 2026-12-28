import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { drawnFold, FOLDING_ROWS, ROW_WIDTH, shows } from "./support/folding-row";

async function settled(row: HTMLElement): Promise<void> {
  await Promise.all(row.getAnimations({ subtree: true }).map((each) => each.finished));
}

test.each(FOLDING_ROWS)(
  "under a mouse, %s trades its face for the chevron in its place",
  async (kind) => {
    expect(matchMedia("(hover: hover)").matches).toBe(true);
    const { row, face, fold, chevron } = drawnFold(kind);
    await userEvent.unhover(row);
    await settled(row);
    expect(shows(face)).toBe(true);
    expect(shows(fold)).toBe(false);

    await userEvent.hover(row);
    await settled(row);
    expect(shows(face)).toBe(false);
    expect(shows(fold)).toBe(true);
    expect(chevron.getBoundingClientRect().right).toBeLessThan(
      row.getBoundingClientRect().left + ROW_WIDTH / 2,
    );
  },
);
