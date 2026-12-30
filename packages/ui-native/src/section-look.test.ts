import { expect, test } from "vitest";
import { sectionFolds } from "./section-look.js";

test("a sidebar section folds once it has a title and no footer, and any other only when asked", () => {
  expect(sectionFolds({ title: "Agents" }, true)).toBe(true);
  expect(sectionFolds({ title: "Agents", footer: "Note" }, true)).toBe(false);
  expect(sectionFolds({}, true)).toBe(false);
  expect(sectionFolds({ title: "Agents" }, false)).toBe(false);
  expect(sectionFolds({ title: "Agents", foldable: true }, false)).toBe(true);
});
