import { describe, expect, it } from "vitest";
import { TASK_TICK, tickTaskItem } from "./task-items.js";

describe("tickTaskItem", () => {
  it("ticks an item whose box holds a tab, as GFM reads one", () => {
    const body = "- [\t] first\n- [ ] second";

    expect(tickTaskItem(body, { index: 0, count: 2, checked: true })).toEqual({
      kind: TASK_TICK.TICKED,
      body: "- [x] first\n- [ ] second",
    });
  });
});
