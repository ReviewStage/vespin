import { describe, expect, it } from "vitest";
import { PAGE_OUTLINE_ROOM, pageOutlineRoomOf } from "./page-outline.js";

describe("pageOutlineRoomOf", () => {
  it("uses the compact header button on narrow side-panel widths", () => {
    expect(pageOutlineRoomOf(0)).toEqual({ room: PAGE_OUTLINE_ROOM.BUTTON, width: 0 });
    expect(pageOutlineRoomOf(400)).toEqual({ room: PAGE_OUTLINE_ROOM.BUTTON, width: 0 });
    expect(pageOutlineRoomOf(640)).toEqual({ room: PAGE_OUTLINE_ROOM.BUTTON, width: 0 });
    expect(pageOutlineRoomOf(859)).toEqual({ room: PAGE_OUTLINE_ROOM.BUTTON, width: 0 });
  });

  it("uses the sticky outline rail on wide desktop widths with a bounded width", () => {
    expect(pageOutlineRoomOf(860)).toEqual({ room: PAGE_OUTLINE_ROOM.RAIL, width: 196 });
    expect(pageOutlineRoomOf(1108)).toEqual({ room: PAGE_OUTLINE_ROOM.RAIL, width: 232 });
    expect(pageOutlineRoomOf(1440)).toEqual({ room: PAGE_OUTLINE_ROOM.RAIL, width: 232 });
  });
});
