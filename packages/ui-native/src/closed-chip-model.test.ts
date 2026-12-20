import { CHIP_REACH, closedChipNote, reachedChipName } from "@repo/features/chip-reach";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { expect, test } from "vitest";
import { closedChipMenu } from "./closed-chip-model.js";
import { GLYPH } from "./glyph.js";

test("a closed chip's hold says it can't be opened and offers nothing to do, as the desktop's card does", () => {
  const [[note, ...more] = []] = closedChipMenu(ENTITY_KIND.AGENT);

  expect(more).toEqual([]);
  expect(note).toMatchObject({
    label: closedChipNote(ENTITY_KIND.AGENT),
    symbol: GLYPH.CLOSED_CHIP,
    disabled: true,
  });
  expect(closedChipMenu(ENTITY_KIND.MESSAGE)[0]?.[0]).toMatchObject({
    label: "You can't open this message.",
  });
});

test("a chip the phone can't open yet, or at all, never names its written label", () => {
  expect(reachedChipName(CHIP_REACH.READING, "Written", "Written", ENTITY_KIND.AGENT)).toBe(
    "Agent",
  );
  expect(reachedChipName(CHIP_REACH.CLOSED, "Live", "Written", ENTITY_KIND.PLAN)).toBe("Task");
});
