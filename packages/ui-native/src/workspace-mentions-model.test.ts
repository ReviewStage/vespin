import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { describe, expect, it } from "vitest";
import {
  type WorkspaceMentionReads,
  workspaceMentionsBuilder,
} from "./workspace-mentions-model.js";

const WORKSPACE = "workspace-ada";

const INVITES: TaskSummary = {
  id: "0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60",
  workspaceId: WORKSPACE,
  name: "Teammate invitations",
  number: 12,
  repository: null,
  createdAt: 2,
  updatedAt: 2,
};

const BILLING: TaskSummary = {
  id: "5d1c8e2a-4b7f-4a9e-8c3d-2f6a1b0e9d7c",
  workspaceId: WORKSPACE,
  name: "Billing usage alerts",
  number: 7,
  repository: null,
  createdAt: 1,
  updatedAt: 1,
};

const TASKS: readonly TaskSummary[] = [INVITES, BILLING];

const AGENT: ListedAgent = {
  id: "81e2a425-6d3f-4a07-92df-9eafb0c1d2e8",
  taskId: "0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60",
  workspaceId: WORKSPACE,
  repository: "ada/relay",
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Invitations agent",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

function thread(id: string, title: string, updatedAt: number): InboxItem {
  return {
    id,
    agentId: AGENT.id,
    key: id,
    revision: 1,
    version: 1,
    title,
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    postedAt: updatedAt,
    updatedAt,
  };
}

const READS: WorkspaceMentionReads = {
  workspaceId: WORKSPACE,
  step: "ada",
  workspaceName: "Ada Labs",
  members: [{ userId: "user-ada", name: "Ada", email: "ada@example.com", you: true }],
  agents: [AGENT],
  tasks: TASKS,
  threads: {
    "0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60": [inboxRowOf(thread("thread-1", "Ship invites?", 10))],
  },
  automations: [],
  machines: [],
  models: undefined,
  personalNames: true,
  now: 0,
};

function afterChange(change: WorkspaceMentionReads) {
  const build = workspaceMentionsBuilder();
  build(READS);

  return { built: build(change), fresh: workspaceMentionsBuilder()(change) };
}

describe("a machine's row in the @ menu", () => {
  it("is heard with whose machine it is and whether it is online", () => {
    const { heard } = workspaceMentionsBuilder()({
      ...READS,
      members: [
        ...READS.members,
        { userId: "user-ben", name: "Ben", email: "ben@example.com", you: false },
      ],
      machines: [
        {
          id: "5c2e8a71-4b9d-4f36-a0e2-7d1b3c5e9f48",
          name: "Studio",
          platform: DEVICE_PLATFORM.DARWIN,
          online: true,
          userId: "user-ada",
        },
        {
          id: "6d3f9b82-5cae-4047-91f3-8e2c4d6fa059",
          name: "Studio",
          platform: DEVICE_PLATFORM.DARWIN,
          online: false,
          userId: "user-ben",
        },
      ],
    });

    expect([...heard.values()]).toEqual(["Your Mac, Online", "Ben's Mac, Offline"]);
  });

  it("names a teammate's machine by its owner only where another shares its name, writing its own name", () => {
    const machine = { platform: DEVICE_PLATFORM.DARWIN, online: true };

    const { rows } = workspaceMentionsBuilder()({
      ...READS,
      members: [
        ...READS.members,
        { userId: "user-ben", name: "Ben Hall", email: "ben@example.com", you: false },
      ],
      machines: [
        { ...machine, id: "machine-1", name: "Studio", userId: "user-ada" },
        { ...machine, id: "machine-2", name: "Studio", userId: "user-ben" },
        { ...machine, id: "machine-3", name: "Ben's MacBook Pro", userId: "user-ben" },
      ],
    });

    expect(rows.machines.map(({ name, written }) => [name, written])).toEqual([
      ["Studio", "Studio"],
      ["Ben's Studio", "Studio"],
      ["Ben's MacBook Pro", "Ben's MacBook Pro"],
    ]);
  });
});

describe("the workspace's mentions, built again as its reads change", () => {
  it("match a fresh build after a delivery that changes only the threads", () => {
    const { built, fresh } = afterChange({
      ...READS,
      threads: {
        "0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60": [
          inboxRowOf(thread("thread-2", "Merge it?", 20)),
          inboxRowOf(thread("thread-1", "Ship invites?", 10)),
        ],
      },
    });

    expect(built).toEqual(fresh);
    expect(built.rows.threads.map((row) => row.name)).toEqual(["Merge it?", "Ship invites?"]);
  });

  it("match a fresh build after a task is renamed, naming it anew", () => {
    const { built, fresh } = afterChange({
      ...READS,
      tasks: [{ ...INVITES, name: "Invite teammates" }, BILLING],
    });

    expect(built).toEqual(fresh);
    expect(built.rows.tasks.map((row) => [row.name, row.key])).toEqual([
      ["Invite teammates", "AL-12"],
      ["Billing usage alerts", "AL-7"],
    ]);
    expect(built.rows.agents.map((row) => row.detail)).toEqual(["Invite teammates"]);
  });

  it("match a fresh build after a Manager takes a personal name, naming it by that with its role beside it", () => {
    const manager: ListedAgent = {
      ...AGENT,
      taskId: null,
      kind: AGENT_KIND.MANAGER,
      title: "Performance",
    };

    const build = workspaceMentionsBuilder();
    const before = build({ ...READS, agents: [manager] });
    const change = { ...READS, agents: [{ ...manager, personalName: "Alex" }] };
    const after = build(change);

    expect(after).toEqual(workspaceMentionsBuilder()(change));
    expect(
      [before, after].map(({ rows, agentNames }) => [
        rows.agents.map((row) => [row.name, row.detail]),
        agentNames.get(manager.id),
      ]),
    ).toEqual([
      [[["Performance", undefined]], "Performance"],
      [[["Alex", "Performance"]], "Alex"],
    ]);
  });

  it("match a fresh build after personal names are turned off, naming a Manager by its role alone", () => {
    const manager: ListedAgent = {
      ...AGENT,
      taskId: null,
      kind: AGENT_KIND.MANAGER,
      title: "Performance",
      personalName: "Alex",
    };

    const build = workspaceMentionsBuilder();
    build({ ...READS, agents: [manager] });
    const change = { ...READS, agents: [manager], personalNames: false };
    const after = build(change);

    expect(after).toEqual(workspaceMentionsBuilder()(change));
    expect(after.rows.agents.map((row) => [row.name, row.detail, row.terms])).toEqual([
      ["Performance", undefined, undefined],
    ]);
    expect(after.agentNames.get(manager.id)).toBe("Performance");
  });

  it("match a fresh build after the model catalog names an untitled Manager's role anew", () => {
    const manager: ListedAgent = {
      ...AGENT,
      taskId: null,
      kind: AGENT_KIND.MANAGER,
      title: null,
      personalName: "Alex",
    };

    const build = workspaceMentionsBuilder();
    build({ ...READS, agents: [manager] });

    const change = {
      ...READS,
      agents: [manager],
      models: [
        { id: manager.model, name: "Opus", provider: MODEL_PROVIDER.ANTHROPIC, efforts: ["high"] },
      ],
    };

    const after = build(change);

    expect(after).toEqual(workspaceMentionsBuilder()(change));
    expect(after.rows.agents.map((row) => [row.name, row.detail])).toEqual([["Alex", "Opus"]]);
  });

  it("match a fresh build after the workspace is renamed, keying its tasks anew", () => {
    const { built, fresh } = afterChange({ ...READS, workspaceName: "Relay" });

    expect(built).toEqual(fresh);
    expect(built.rows.tasks.map((row) => row.key)).toEqual(["RELA-12", "RELA-7"]);
  });
});
