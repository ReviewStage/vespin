import { expect, test } from "vitest";
import { ANSWER_FIELD, drawnValue, fieldWords, typedValue } from "./answer-field-model.js";

test.each([
  [ANSWER_FIELD.NUMBER, "7."],
  [ANSWER_FIELD.NUMBER, "1,50"],
  [ANSWER_FIELD.NUMBER, "."],
  [ANSWER_FIELD.TEXT, "two words "],
  [ANSWER_FIELD.TEXT, " "],
])("a %s field keeps %j as typed while its draft holds that value", (kind, typed) => {
  const drafted = String(drawnValue(typedValue(kind, typed)));

  expect(fieldWords(kind, typed, drafted)).toBe(typed);
});

test("a field shows its draft once the draft is replaced or emptied", () => {
  expect(fieldWords(ANSWER_FIELD.NUMBER, "7.", "20")).toBe("20");
  expect(fieldWords(ANSWER_FIELD.TEXT, "staging", "production")).toBe("production");
  expect(fieldWords(ANSWER_FIELD.TEXT, "staging", "")).toBe("");
});
