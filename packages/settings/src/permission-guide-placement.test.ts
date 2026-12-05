import { expect, it } from "vitest";
import { guidePosition } from "./permission-guide-placement.js";

const WORK_AREA = { x: 0, y: 25, width: 1512, height: 920 };

const GUIDE = { width: 400, height: 470 };

it.each([
  {
    beside: "right of System Settings, top edges aligned",
    settings: { x: 200, y: 120, width: 700, height: 600 },
    expected: { x: 912, y: 120 },
  },
  {
    beside: "left of it once the right side would leave the screen",
    settings: { x: 900, y: 120, width: 560, height: 600 },
    expected: { x: 488, y: 120 },
  },
])("stands $beside", ({ settings, expected }) => {
  expect(guidePosition(settings, GUIDE, WORK_AREA)).toEqual(expected);
});
