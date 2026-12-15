import { AGENT_KIND, MANAGER_ROLE } from "@repo/features/agent-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import {
  agentCandidate,
  MENTION_OFFER_KIND,
  mentionOffer,
  mentionPaths,
  skillCandidate,
  taskCandidate,
} from "@repo/features/mention-offer";
import { describe, expect, it } from "vitest";
import {
  MENTION_PICK,
  mentionPickOf,
  offeredRowId,
  placeMentionSources,
  type WorkspaceMentions,
} from "./mention-source-model.js";

const STEP = "stage";

const shared: WorkspaceMentions = {
  workspaceId: "workspace-1",
  step: STEP,
  agents: [],
  tasks: [
    taskCandidate({ id: "task-own", name: "Fix the refresh" }, "STAG-1", STEP),
    taskCandidate({ id: "task-other", name: "Ship the release" }, "STAG-2", STEP),
  ],
  people: [],
  threads: [],
  automations: [],
  machines: [],
  readerId: undefined,
  pending: new Set(),
};

describe("placeMentionSources", () => {
  it("offers every task but the box's own, in a composer on that task", () => {
    const sources = placeMentionSources(shared, {
      taskId: "task-own",
      agentId: undefined,
      typed: false,
      found: [],
      followerIds: new Set(),
      pages: [],
      pullRequests: [],
      files: mentionPaths([]),
      pending: new Set(),
    });

    expect(sources.tasks.map((task) => task.name)).toEqual(["Ship the release"]);
  });

  it("offers Managers apart from task agents, Chief of Staff first", () => {
    const withAgents: WorkspaceMentions = {
      ...shared,
      agents: [
        {
          ...agentCandidate({ id: "task-agent", name: "Fix auth" }, STEP),
          taskId: "task-other",
          archived: false,
          summary: { taskId: "task-other" },
        },
        {
          ...agentCandidate({ id: "manager-agent", name: "Product" }, STEP),
          taskId: undefined,
          archived: false,
          summary: { kind: AGENT_KIND.MANAGER, taskId: null },
        },
        {
          ...agentCandidate({ id: "chief-agent", name: "Chief of Staff" }, STEP),
          taskId: undefined,
          archived: false,
          summary: {
            kind: AGENT_KIND.MANAGER,
            managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
            taskId: null,
          },
        },
      ],
    };

    const sources = placeMentionSources(withAgents, {
      taskId: "task-own",
      agentId: undefined,
      typed: false,
      found: [],
      followerIds: new Set(),
      pages: [],
      pullRequests: [],
      files: mentionPaths([]),
      pending: new Set(),
    });

    expect(sources.managers.map((agent) => agent.id)).toEqual(["chief-agent", "manager-agent"]);
    expect(sources.agents.map((agent) => agent.id)).toEqual(["task-agent"]);
  });
});

describe("mentionPickOf", () => {
  it("writes a skill picked from the @ list as its /name, as the panel's chip does", () => {
    const sources = placeMentionSources(shared, {
      taskId: undefined,
      agentId: undefined,
      typed: true,
      found: [],
      followerIds: new Set(),
      pages: [],
      pullRequests: [],
      files: mentionPaths([]),
      skills: [skillCandidate({ name: "release-notes", description: "Write the release notes" })],
      pending: new Set(),
    });

    const offered = mentionOffer({ ...sources, description: [], dates: () => [] }, "release");

    const group = offered.groups.find((each) =>
      each.rows.some((row) => offeredRowId(row) === "release-notes"),
    );

    expect(group).toBeDefined();
    expect(mentionPickOf(offered, group?.title ?? "", "release-notes")).toEqual({
      kind: MENTION_PICK.REWRITE,
      words: "/release-notes ",
      offerKind: MENTION_OFFER_KIND.SKILL,
    });
  });

  it("carries offerKind on entity picks and omits it on Browse narrowing", () => {
    const sources = placeMentionSources(shared, {
      taskId: undefined,
      agentId: undefined,
      typed: false,
      found: [],
      followerIds: new Set(),
      pages: [],
      pullRequests: [],
      files: mentionPaths([]),
      pending: new Set(),
    });

    const bare = mentionOffer({ ...sources, description: [], dates: () => [] }, "");
    const browseGroup = bare.groups.find((each) => each.title === "Browse");
    const tasksChoice = browseGroup?.rows.find((row) => row.name === "Tasks");
    expect(tasksChoice).toBeDefined();

    const browsePick = mentionPickOf(
      bare,
      browseGroup?.title ?? "",
      tasksChoice === undefined ? "" : offeredRowId(tasksChoice),
    );

    expect(browsePick).toEqual({ kind: MENTION_PICK.REWRITE, words: "@tasks:" });

    const searched = mentionOffer({ ...sources, description: [], dates: () => [] }, "Ship");
    const taskGroup = searched.groups.find((each) => each.title === "Tasks");
    const taskPick = mentionPickOf(searched, taskGroup?.title ?? "", "task-other");

    expect(taskPick?.kind).toBe(MENTION_PICK.PILL);
    expect(taskPick?.offerKind).toBe(MENTION_OFFER_KIND.TASK);
  });
});

describe("placeMentionSources' apps", () => {
  it("offers the apps a member's machines allow, named as each machine posted it", () => {
    const sources = placeMentionSources(shared, {
      taskId: undefined,
      agentId: undefined,
      typed: true,
      found: [],
      followerIds: new Set(),
      pages: [],
      pullRequests: [],
      files: mentionPaths([]),
      allowedApps: [
        {
          deviceId: "0d6f1c2e-5b7a-4c39-9e1d-2f8a4b6c7d10",
          name: "Ada's MacBook Pro",
          apps: ["com.figma.Desktop"],
          looks: [{ app: "com.figma.Desktop", name: "Figma" }],
        },
      ],
      pending: new Set(),
    });

    const offered = mentionOffer({ ...sources, description: [], dates: () => [] }, "fig");

    expect(offered.groups.flatMap((group) => group.rows.map((row) => row.name))).toContain("Figma");
  });
});

describe("placeMentionSources' servers", () => {
  it("offers a connected server and its tools, as the panel's @ list offers them", () => {
    const sources = placeMentionSources(shared, {
      taskId: undefined,
      agentId: undefined,
      typed: true,
      found: [],
      followerIds: new Set(),
      pages: [],
      pullRequests: [],
      files: mentionPaths([]),
      servers: [{ provider: INTEGRATION_PROVIDER.NOTION, connection: "notion", name: "Notion" }],
      toolsOf: () => [{ name: "search" }],
      pending: new Set(),
    });

    const offered = mentionOffer({ ...sources, description: [], dates: () => [] }, "notion");
    const names = offered.groups.flatMap((group) => group.rows.map((row) => row.name));

    expect(names).toContain("Notion");
    expect(names).toContain("Notion · search");
  });

  it("browses the MCP servers from a bare @ and narrows a server to its tools", () => {
    const sources = placeMentionSources(shared, {
      taskId: undefined,
      agentId: undefined,
      typed: false,
      found: [],
      followerIds: new Set(),
      pages: [],
      pullRequests: [],
      files: mentionPaths([]),
      servers: [{ provider: INTEGRATION_PROVIDER.NOTION, connection: "notion", name: "Notion" }],
      toolsOf: () => [{ name: "search" }],
      pending: new Set(),
    });

    const named = (query: string) =>
      mentionOffer({ ...sources, description: [], dates: () => [] }, query).groups.flatMap(
        (group) => group.rows.map((row) => row.name),
      );

    expect(named("")).toContain("MCP servers");
    expect(named("notion:")).toContain("Notion · search");
  });
});
