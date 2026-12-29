import { expect, it } from "vitest";
import { MANAGER_ROLE } from "./agent-wire.js";
import { managerAsk, managerGreeting } from "./manager-greeting.js";
import { managerDisplayName } from "./model-label.js";

const MANAGER = { title: "Performance", model: "claude-opus-5-5" };

it.each([
  { personalName: "Alex", shown: "Alex" },
  { personalName: null, shown: "Performance" },
  { personalName: undefined, shown: "Performance" },
])(
  "a Manager whose personal name is $personalName greets and is asked as $shown",
  ({ personalName, shown }) => {
    const manager = { ...MANAGER, personalName };

    expect(managerGreeting(manager)).toMatch(`Hi, I'm ${shown}, a Manager. `);
    expect(managerAsk(managerDisplayName(manager))).toMatch(`Ask ${shown} to `);
  },
);

it("a Chief of Staff greets by its role, whatever its personal name", () => {
  const chief = { ...MANAGER, personalName: "Alex", managerRole: MANAGER_ROLE.CHIEF_OF_STAFF };

  expect(managerGreeting(chief)).toMatch("Hi, I'm your Chief of Staff, ");
});
