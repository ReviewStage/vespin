import { expect, test } from "vitest";
import { POPOVER_ALIGN, POPOVER_SIDE, popoverPlace } from "./popover-place.js";

const ROOM = { left: 0, top: 0, right: 400, bottom: 600 };

const TALL_ANCHOR = { left: 20, top: 50, right: 300, bottom: 560 };

test.each([
  { height: 300, side: POPOVER_SIDE.ABOVE, room: 240, shift: 202 },
  { height: 20, side: POPOVER_SIDE.BELOW, room: 28, shift: 0 },
])(
  "a float $height tall by an anchor with room on neither side keeps the least it asks by moving over the anchor only when it does not fit",
  ({ height, side, room, shift }) => {
    const place = popoverPlace({
      anchor: TALL_ANCHOR,
      room: ROOM,
      width: 280,
      height,
      align: POPOVER_ALIGN.START,
      side: POPOVER_SIDE.BELOW,
      least: 240,
    });

    expect({ side: place.side, room: place.room, shift: place.shift }).toEqual({
      side,
      room,
      shift,
    });
  },
);
