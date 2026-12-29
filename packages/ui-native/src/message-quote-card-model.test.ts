import { expect, test } from "vitest";
import { foldedQuoteHeight, quoteFolds } from "./message-quote-card-model.js";

test("a quote folds once its words pass six lines, at any text size", () => {
  const atSize = (scale: number) => {
    const folded = foldedQuoteHeight(scale);
    const line = folded / 6;

    return [quoteFolds(line, folded), quoteFolds(line * 6, folded), quoteFolds(line * 7, folded)];
  };

  expect({ regular: atSize(1), large: atSize(1.35) }).toEqual({
    regular: [false, false, true],
    large: [false, false, true],
  });
});
