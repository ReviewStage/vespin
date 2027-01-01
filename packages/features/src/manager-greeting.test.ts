import { expect, it } from "vitest";
import { managerAsk } from "./manager-greeting.js";
import { managerDisplayName } from "./model-label.js";

const MANAGER = { title: "Performance", model: "claude-opus-5-5" };

it.each([
  { personalName: "Alex", shown: "Alex" },
  { personalName: null, shown: "Performance" },
  { personalName: undefined, shown: "Performance" },
])(
  "a manager whose personal name is $personalName is asked as $shown",
  ({ personalName, shown }) => {
    expect(managerAsk(managerDisplayName({ ...MANAGER, personalName }))).toMatch(
      `Ask ${shown} to `,
    );
  },
);
