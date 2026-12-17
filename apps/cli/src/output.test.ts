import { PRODUCT_NAME } from "@repo/features/product-name";
import { describe, expect, it } from "vitest";
import { unexpectedFailureLine } from "./output.js";

describe("unexpectedFailureLine", () => {
  it("includes an Error's message alongside its name", () => {
    expect(unexpectedFailureLine(new TypeError("cannot read property"))).toBe(
      `${PRODUCT_NAME} CLI failed unexpectedly (TypeError): cannot read property`,
    );
  });

  it("omits the suffix when an Error has a blank message or the cause is not an Error", () => {
    expect(unexpectedFailureLine(new TypeError("   "))).toBe(
      `${PRODUCT_NAME} CLI failed unexpectedly (TypeError).`,
    );
    expect(unexpectedFailureLine(42)).toBe(`${PRODUCT_NAME} CLI failed unexpectedly (number).`);
  });
});
