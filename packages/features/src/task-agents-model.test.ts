import assert from "node:assert/strict";
import { test } from "vitest";
import { AGENT_MACHINE } from "./agent-wire.js";
import { GITHUB_ACCESS } from "./github-repositories-wire.js";
import { type AgentQueueReach, controlsQueue } from "./task-agents-model.js";

const STARTER = "starter";
const TEAMMATE = "teammate";

test.each<[string, AgentQueueReach, string, boolean]>([
  [
    "its starter may, on their own Mac",
    { starterId: STARTER, machine: AGENT_MACHINE.DEVICE },
    STARTER,
    true,
  ],
  [
    "a teammate may, on a cloud agent",
    { starterId: STARTER, machine: AGENT_MACHINE.VERCEL },
    TEAMMATE,
    true,
  ],
  [
    "a teammate may not, on the starter's Mac",
    { starterId: STARTER, machine: AGENT_MACHINE.DEVICE },
    TEAMMATE,
    false,
  ],
  [
    "a teammate may not, on the starter's own GitHub token",
    { starterId: STARTER, githubAccess: GITHUB_ACCESS.TOKEN },
    TEAMMATE,
    false,
  ],
])("who changes an agent's queue: %s", (_, agent, readerId, controls) => {
  assert.equal(controlsQueue(agent, readerId), controls);
});
