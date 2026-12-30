import { describe, expect, it } from "vitest";
import { GLYPH } from "./glyph.js";
import { ROW_ACTION_TONE, type RowAction } from "./row-menu-model.js";
import {
  SWIPE_ACTION_WIDTH,
  SWIPE_EDGE,
  swipedInFull,
  swipePanes,
  swipeSettlesAt,
} from "./swipe-row-model.js";

const WIDTH = 390;

function act(tone: RowAction["tone"]): RowAction {
  return { label: tone, symbol: GLYPH.CHECK, tone, onPress: () => undefined };
}

const read = act(ROW_ACTION_TONE.READ);
const done = act(ROW_ACTION_TONE.DONE);

describe("a feed card's swipes", () => {
  it("rests on the card, one action's width from each edge it opens", () => {
    const panes = swipePanes({ leading: [read], trailing: [done] }, WIDTH);

    expect(panes.snaps.map((snap) => snap - panes.rest)).toEqual([
      -SWIPE_ACTION_WIDTH,
      0,
      SWIPE_ACTION_WIDTH,
    ]);
  });

  it("has nowhere to go toward an edge with no action", () => {
    const panes = swipePanes({ leading: [read], trailing: [] }, WIDTH);

    expect(panes.trailing.width).toBe(0);
    expect(Math.max(...panes.snaps)).toBe(panes.rest);
  });

  it("takes the first action when let go past half the card, and only then", () => {
    const panes = swipePanes({ leading: [read], trailing: [done] }, WIDTH);

    expect(swipedInFull(panes, panes.rest + SWIPE_ACTION_WIDTH, WIDTH)).toBeUndefined();
    expect(swipedInFull(panes, panes.rest + WIDTH / 2, WIDTH)).toBe(SWIPE_EDGE.TRAILING);
    expect(swipedInFull(panes, panes.rest - WIDTH / 2, WIDTH)).toBe(SWIPE_EDGE.LEADING);
  });

  it("settles open when let go past its action but short of the whole swipe", () => {
    const panes = swipePanes({ leading: [read], trailing: [done] }, WIDTH);
    const open = panes.rest + SWIPE_ACTION_WIDTH;

    expect(swipeSettlesAt(panes, open + 40)).toBe(open);
    expect(swipeSettlesAt(panes, open - 40)).toBeUndefined();
  });

  it("opens a submenu's button but never takes it on a full swipe", () => {
    const remind = { label: "Remind me", symbol: GLYPH.TIME, choices: [] };
    const panes = swipePanes({ leading: [], trailing: [remind, done] }, WIDTH);

    expect(panes.trailing.width).toBe(SWIPE_ACTION_WIDTH * 2);
    expect(swipedInFull(panes, panes.rest + WIDTH, WIDTH)).toBeUndefined();
  });

  it("never takes an action that asks first on a full swipe", () => {
    const panes = swipePanes({ leading: [], trailing: [act(ROW_ACTION_TONE.DESTRUCTIVE)] }, WIDTH);

    expect(panes.trailing.width).toBe(SWIPE_ACTION_WIDTH);
    expect(swipedInFull(panes, panes.rest + WIDTH, WIDTH)).toBeUndefined();
  });
});
