import assert from "node:assert/strict";
import { AGENT_BRIEF, AGENT_MACHINE, MANAGER_ROLE } from "@repo/features/agent-wire";
import { Option } from "effect";
import { test } from "vitest";
import { TOOL_GATE, type ToolGate } from "../tool-catalog/gates.js";
import { NO_EXPERIMENT_ON } from "../workspace-experiment-on.js";
import { coderInstructions, managerInstructions } from "./instructions.js";

/**
 * instructions.test.ts -- whom an agent is told it works for: a coder, the
 * developer who started it; a Manager, whichever member asked; and which
 * repositories a Chief of Staff offers to survey.
 */

const STARTER = "00000000-0000-4000-8000-000000000002";

const OWN = {
  id: "00000000-0000-4000-8000-000000000001",
  runsOn: { machine: AGENT_MACHINE.VERCEL },
  developer: { userId: STARTER, name: "Ada Lovelace" },
  startedByAgent: false,
} as const;

const instructionsOf = (gates: readonly ToolGate[]) =>
  coderInstructions("acme/app", AGENT_BRIEF.BLANK, undefined, OWN, {
    agent: Option.none(),
    open: new Set(gates),
    experiments: NO_EXPERIMENT_ON,
  });

test("a coder is told the developer it works for, and a Manager that it acts for whichever member asked, its starter named as the one who set it up", () => {
  const coder = instructionsOf([TOOL_GATE.REPOSITORY, TOOL_GATE.SANDBOX]);
  const manager = instructionsOf([TOOL_GATE.REPOSITORY, TOOL_GATE.SANDBOX, TOOL_GATE.MANAGER]);

  assert.ok(
    coder.includes(
      `The developer you work for: userId \`${STARTER}\`, mention \`[@Ada Lovelace](https://vespin.dev/acme/person/${STARTER})\`, as \`startedBy\`, \`to\`, and \`assignee\` take them.`,
    ),
  );

  assert.ok(!manager.includes("developer you work for"));
  assert.ok(manager.includes("You work for the members of this workspace"));
  assert.ok(manager.includes("act for whoever asked"));
  assert.ok(
    manager.includes(`Your starter set you up, and your tools act as them: userId \`${STARTER}\``),
  );
});

test("a Chief of Staff offers to survey its workspace's own repositories alone: the one without asking, one of several asked once, and none by pointing to add one", () => {
  const chiefOf = (workspaceRepositories: readonly string[]) =>
    managerInstructions(
      {
        name: "Chief of Staff",
        repositories: [],
        role: MANAGER_ROLE.CHIEF_OF_STAFF,
        workspaceRepositories,
      },
      true,
    );

  const one = chiefOf(["acme/app"]);
  const several = chiefOf(["acme/app", "acme/web"]);
  const none = chiefOf([]);

  assert.ok(one.includes("`acme/app`: if they say yes, survey it without asking which."));
  assert.ok(several.includes("`acme/app`, `acme/web`: if they say yes, ask once which to survey"));
  assert.ok(several.includes("a single choice"));
  assert.ok(none.includes("point them to add one to the workspace"));
  assert.ok(!managerInstructions({ name: "Billing", repositories: [] }, true).includes("survey"));
});
