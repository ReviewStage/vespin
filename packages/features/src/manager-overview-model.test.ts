import { expect, it } from "vitest";
import { AGENT_STATUS } from "./agent-wire.js";
import { managerCardCounts, managerWorkingByDelegation } from "./manager-overview-model.js";

const MANAGER_ID = "manager";

const SETTLED_WORKER = {
  id: "settled-worker",
  startedByAgentId: MANAGER_ID,
  status: AGENT_STATUS.COMPLETED,
};

const ACTIVE_WORKER = {
  id: "active-worker",
  startedByAgentId: MANAGER_ID,
  status: AGENT_STATUS.RUNNING,
};

it.each([
  {
    workers: "one of its workers is active",
    agents: [SETTLED_WORKER, ACTIVE_WORKER],
    working: true,
  },
  { workers: "all of its workers settled", agents: [SETTLED_WORKER], working: false },
  {
    workers: "only another Manager's worker is active",
    agents: [SETTLED_WORKER, { ...ACTIVE_WORKER, startedByAgentId: "other-manager" }],
    working: false,
  },
])("reports delegated work as $working when $workers", ({ agents, working }) => {
  const counts = managerCardCounts({ managerId: MANAGER_ID, agents, pullRequests: [], waiting: 1 });

  expect(managerWorkingByDelegation(AGENT_STATUS.COMPLETED, counts)).toBe(working);
});
