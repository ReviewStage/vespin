import { describe, expect, test } from "vitest";
import {
  ANNOTATION_CORNER,
  boxFromDrag,
  MIN_BOX_FRACTION,
  movedBox,
  resizedBox,
} from "./image-annotation.js";

describe("image annotation geometry", () => {
  test("boxFromDrag normalizes a top-left to bottom-right drag", () => {
    const box = boxFromDrag({ x: 0.2, y: 0.3 }, { x: 0.6, y: 0.7 }, "box-1");

    expect(box?.id).toBe("box-1");
    expect(box?.x).toBeCloseTo(0.2);
    expect(box?.y).toBeCloseTo(0.3);
    expect(box?.width).toBeCloseTo(0.4);
    expect(box?.height).toBeCloseTo(0.4);
  });

  test("boxFromDrag normalizes a reverse drag and clamps outside bounds", () => {
    const box = boxFromDrag({ x: 1.2, y: 0.8 }, { x: -0.1, y: 0.2 }, "box-1");

    expect(box?.id).toBe("box-1");
    expect(box?.x).toBeCloseTo(0);
    expect(box?.y).toBeCloseTo(0.2);
    expect(box?.width).toBeCloseTo(1);
    expect(box?.height).toBeCloseTo(0.6);
  });

  test("boxFromDrag ignores drags smaller than the minimum threshold", () => {
    expect(boxFromDrag({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.505 }, "box-1")).toBeUndefined();
  });

  test("movedBox clamps translation within the image bounds", () => {
    const box = { id: "box-1", x: 0.2, y: 0.3, width: 0.4, height: 0.3 };

    expect(movedBox(box, 0.9, 0.9)).toEqual({
      id: "box-1",
      x: 0.6,
      y: 0.7,
      width: 0.4,
      height: 0.3,
    });

    expect(movedBox(box, -0.5, -0.5)).toEqual({
      id: "box-1",
      x: 0,
      y: 0,
      width: 0.4,
      height: 0.3,
    });
  });

  test("resizedBox anchors the opposite corner and respects minimum size", () => {
    const box = { id: "box-1", x: 0.2, y: 0.2, width: 0.4, height: 0.4 };

    const grownSe = resizedBox(box, ANNOTATION_CORNER.SE, { x: 0.9, y: 0.8 });
    expect(grownSe.x).toBeCloseTo(0.2);
    expect(grownSe.y).toBeCloseTo(0.2);
    expect(grownSe.width).toBeCloseTo(0.7);
    expect(grownSe.height).toBeCloseTo(0.6);

    const shrunkNw = resizedBox(box, ANNOTATION_CORNER.NW, { x: 0.9, y: 0.9 });
    expect(shrunkNw.width).toBeCloseTo(MIN_BOX_FRACTION);
    expect(shrunkNw.height).toBeCloseTo(MIN_BOX_FRACTION);
    expect(shrunkNw.x + shrunkNw.width).toBeCloseTo(0.6);
    expect(shrunkNw.y + shrunkNw.height).toBeCloseTo(0.6);
  });
});
