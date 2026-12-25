import { expect, it } from "vitest";

import { flowArgumentProblems } from "./flow-arguments.ts";

it("names an unquoted argument in a flow written in YAML's inline style", () => {
  const flow = [
    "appId: dev.vespin.app",
    "---",
    '- launchApp: { arguments: { fixture: inbox, emptyTasks: true, late: yes, count: "3" } }',
    "",
  ].join("\n");
  expect(flowArgumentProblems("start.yaml", flow)).toEqual([
    "start.yaml: arguments.emptyTasks reads as true",
    "start.yaml: arguments.late reads as true",
  ]);
});
