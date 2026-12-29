import { expect, it } from "vitest";
import { managerDisplayName } from "./model-label.js";

const MANAGER = { title: "Performance", model: "claude-opus-5-5" };

it.each([
  { personalName: "Alex", shown: "Alex" },
  { personalName: " Alex ", shown: "Alex" },
  { personalName: null, shown: "Performance" },
  { personalName: undefined, shown: "Performance" },
  { personalName: "", shown: "Performance" },
  { personalName: "  ", shown: "Performance" },
])("a Manager whose personal name is $personalName shows as $shown", ({ personalName, shown }) => {
  expect(managerDisplayName({ ...MANAGER, personalName })).toBe(shown);
});

it("a Manager sent without a personal name shows its title", () => {
  expect(managerDisplayName(MANAGER)).toBe("Performance");
});
