import { expect, it } from "vitest";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "./agent-wire.js";
import {
  isPendingManager,
  managersWithPending,
  pendingAsked,
  pendingMade,
} from "./pending-managers-model.js";

const WORKSPACE_ID = "workspace-1";

const LISTED: ListedAgent = {
  id: "5e1d2c3b-4a59-4687-9a1b-2c3d4e5f6071",
  taskId: null,
  model: "claude-opus-5-5",
  effort: "high",
  title: "Release manager",
  kind: AGENT_KIND.MANAGER,
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  workspaceId: WORKSPACE_ID,
  repository: null,
};

it("a Manager asked for stands as Starting until the list carries the Manager it became, and is left out in that very read", () => {
  const asked = pendingAsked([], {
    key: "create-1",
    workspaceId: WORKSPACE_ID,
    name: "Triage",
    face: undefined,
    model: "claude-opus-5-5",
    effort: "high",
    at: 2,
  });

  const going = managersWithPending([LISTED], asked, WORKSPACE_ID);
  const row = going.managers.find(isPendingManager);

  expect(going.managers).toHaveLength(2);
  expect([row?.id, row?.title, row?.status]).toEqual(["create-1", "Triage", AGENT_STATUS.STARTING]);
  expect(managersWithPending([LISTED], asked, "workspace-2").managers).toEqual([LISTED]);

  // The service answered; its read has not carried the Manager yet, so the row stands.
  const made = pendingMade(asked, "create-1", "6f2e3d4c-5b6a-4798-8b2c-3d4e5f607182");
  expect(managersWithPending([LISTED], made, WORKSPACE_ID).managers.some(isPendingManager)).toBe(
    true,
  );

  const triage = { ...LISTED, id: "6f2e3d4c-5b6a-4798-8b2c-3d4e5f607182", title: "Triage" };
  const carried = managersWithPending([LISTED, triage], made, WORKSPACE_ID);

  expect(carried.managers).toEqual([LISTED, triage]);
  expect(carried.carried.map((each) => each.key)).toEqual(["create-1"]);
});
