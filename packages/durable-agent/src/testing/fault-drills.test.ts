import { describe, expect, it } from "vitest";
import { FAULT_DRILL, FAULT_DRILLS } from "./index.js";

describe("fault drills", () => {
  it("cover every drill once", () => {
    expect(FAULT_DRILLS.map((drill) => drill.name).sort()).toEqual(
      Object.values(FAULT_DRILL).sort(),
    );
  });

  it.each(FAULT_DRILLS.map((drill) => [drill.name, drill] as const))(
    "%s recovers",
    async (_name, drill) => {
      expect(await drill.run()).toEqual([]);
    },
  );
});
