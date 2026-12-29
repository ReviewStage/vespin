import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { rankedBySearch } from "@repo/features/search-found-model";
import { describe, expect, it } from "vitest";
import { managerNames } from "./manager-names.js";

const MANAGER: ListedAgent = {
  id: "manager",
  taskId: null,
  model: "claude-opus-5-5",
  effort: "high",
  title: "Performance",
  personalName: "Alex",
  kind: AGENT_KIND.MANAGER,
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  workspaceId: "workspace",
  repository: null,
  startedBy: { userId: "user-ada", name: "Ada Lovelace" },
};

const HOLDER = {
  agent: {
    id: MANAGER.id,
    name: "Performance",
    personalName: "Alex",
    model: MANAGER.model,
    workspaceId: MANAGER.workspaceId,
    repository: null,
  },
};

describe.each([
  { flag: "on", personal: true, shown: "Alex" },
  { flag: "off", personal: false, shown: "Performance" },
])("a Performance Manager named Alex, with the flag $flag", ({ personal, shown }) => {
  const names = managerNames(personal);

  it(`shows as ${shown} on its rows, its Inbox threads, and in its greeting`, () => {
    expect(names.nameOf(MANAGER)).toBe(shown);
    expect(names.holderNameOf(HOLDER)).toBe(shown);
    expect(names.greetingOf(MANAGER)).toMatch(`Hi, I'm ${shown}, a Manager.`);
  });

  it("is found by its title, and by its personal name only where that is shown", () => {
    const found = (query: string) =>
      rankedBySearch([MANAGER], query, (agent) => names.searchSubjectOf(agent, undefined));

    expect(found("Performance")).toEqual([MANAGER]);
    expect(found("Alex")).toEqual(personal ? [MANAGER] : []);
  });
});

it("a Manager with no personal name shows as its title with the flag on", () => {
  expect(managerNames(true).nameOf({ ...MANAGER, personalName: null })).toBe("Performance");
});
