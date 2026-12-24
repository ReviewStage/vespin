import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { describe, expect, it } from "vitest";
import {
  mentionSourceStore,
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
  now: 0,
};

function afterChange(change: WorkspaceMentionReads) {
  const build = workspaceMentionsBuilder();
  build(READS);

  return { built: build(change), fresh: workspaceMentionsBuilder()(change) };
}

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

  it("match a fresh build after the workspace is renamed, keying its tasks anew", () => {
    const { built, fresh } = afterChange({ ...READS, workspaceName: "Relay" });

    expect(built).toEqual(fresh);
    expect(built.rows.tasks.map((row) => row.key)).toEqual(["RELA-12", "RELA-7"]);
  });
});

function publishable(workspaceId: string): WorkspaceMentionReads {
  return {
    workspaceId,
    step: workspaceId,
    workspaceName: undefined,
    members: [{ userId: "ada", name: "Ada", email: "ada@example.com", you: false }],
    agents: [],
    tasks: [],
    threads: undefined,
    automations: [],
    machines: [],
    models: undefined,
    now: 0,
  };
}

it("builds on publish and reads back the published snapshot", () => {
  const store = mentionSourceStore(workspaceMentionsBuilder());
  let heard = store.read();
  store.subscribe(() => {
    heard = store.read();
  });

  expect(heard).toBeUndefined();
  store.publish(publishable("one"));
  expect(heard?.rows.people.map((person) => person.name)).toEqual(["Ada"]);
  expect(store.read()).toBe(heard);

  store.publish(undefined);
  expect(heard).toBeUndefined();
});

it("wants the newest box's workspace until that box lets go", () => {
  const store = mentionSourceStore(workspaceMentionsBuilder());
  const composer = Symbol("composer");
  const sheet = Symbol("sheet");

  expect(store.want(composer, "one")).toBe("one");
  expect(store.want(sheet, "two")).toBe("two");
  expect(store.want(sheet, undefined)).toBe("one");
  expect(store.want(composer, undefined)).toBeUndefined();
});
