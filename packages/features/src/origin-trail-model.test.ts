import { describe, expect, it } from "vitest";
import { FROM_MESSAGE_HOW } from "./agent-wire.js";
import {
  ORIGIN_ROOT,
  type OriginAgent,
  originLineOf,
  originTrailOf,
  slackOriginOf,
  taskOriginTrailOf,
  taskRequesterOf,
} from "./origin-trail-model.js";
import { DESCRIPTION_ACTOR } from "./task-wire.js";

const ASKED = { agentId: "chief", chatId: "chat-1", how: FROM_MESSAGE_HOW.NAMED };

const RUN = { runId: "run-1", automationId: "auto-1", name: "Sentry alerts", firedAt: 50 };

function agent(id: string, fields: Partial<OriginAgent> = {}): OriginAgent {
  return { id, taskId: null, createdAt: 0, ...fields };
}

function rows(...agents: OriginAgent[]) {
  const byId = new Map(agents.map((each) => [each.id, each]));

  return (agentId: string) => byId.get(agentId);
}

describe("originTrailOf", () => {
  it("roots a relayed chain at the member's message and lists each start in order", () => {
    const chief = agent("chief", { startedBy: { userId: "dean", name: "Dean" }, createdAt: 1 });
    const fixer = agent("fixer", { startedByAgentId: "chief", fromMessage: ASKED, createdAt: 5 });

    const worker = agent("worker", {
      startedByAgentId: "fixer",
      taskId: "task-1",
      fromMessage: ASKED,
      createdAt: 9,
    });

    expect(originTrailOf(worker, rows(chief, fixer, worker))).toEqual({
      root: { kind: ORIGIN_ROOT.MESSAGE, from: ASKED },
      starts: [
        { by: "chief", agentId: "fixer", taskId: undefined, at: 5 },
        { by: "fixer", agentId: "worker", taskId: "task-1", at: 9 },
      ],
      via: "fixer",
      opener: "worker",
      missing: undefined,
    });
  });

  it.each([
    {
      case: "an automation's run",
      top: agent("run", { automationId: "auto-1", automationName: "Nightly", createdAt: 3 }),
      root: {
        kind: ORIGIN_ROOT.AUTOMATION,
        automationId: "auto-1",
        name: "Nightly",
        started: "run",
        at: 3,
      },
    },
    {
      case: "a member's own start",
      top: agent("run", { startedBy: { userId: "ada", name: "Ada" }, createdAt: 3 }),
      root: { kind: ORIGIN_ROOT.PERSON, userId: "ada", name: "Ada", started: "run", at: 3 },
    },
  ])("roots a chain with no message at $case", ({ top, root }) => {
    expect(originTrailOf(top, rows(top)).root).toEqual(root);
  });

  it("roots work an automation's run woke a standing Manager to start at the automation", () => {
    const chief = agent("chief", { startedBy: { userId: "dean", name: "Dean" }, createdAt: 1 });

    const manager = agent("manager", {
      startedByAgentId: "chief",
      startedBy: { userId: "dean", name: "Dean" },
      fromMessage: ASKED,
      createdAt: 2,
    });

    const worker = agent("worker", {
      startedByAgentId: "manager",
      taskId: "task-1",
      originRun: RUN,
      createdAt: 60,
    });

    const helper = agent("helper", {
      startedByAgentId: "worker",
      taskId: "task-1",
      originRun: RUN,
      createdAt: 70,
    });

    const byRun = {
      kind: ORIGIN_ROOT.AUTOMATION,
      automationId: "auto-1",
      name: "Sentry alerts",
      started: "manager",
      at: 50,
    };

    const trail = originTrailOf(helper, rows(chief, manager, worker, helper));

    expect(trail).toEqual({
      root: byRun,
      starts: [
        { by: "manager", agentId: "worker", taskId: "task-1", at: 60 },
        { by: "worker", agentId: "helper", taskId: "task-1", at: 70 },
      ],
      via: "worker",
      opener: "helper",
      missing: undefined,
    });
    expect(originLineOf(trail).map(({ agentId }) => agentId)).toEqual([
      "manager",
      "worker",
      "helper",
    ]);
    expect(originTrailOf(worker, rows(manager, worker))).toMatchObject({
      root: byRun,
      missing: undefined,
    });
  });

  it("stops at an ancestor not yet read and names it to be fetched", () => {
    const worker = agent("worker", { startedByAgentId: "gone", createdAt: 4 });

    expect(originTrailOf(worker, rows(worker))).toMatchObject({
      root: undefined,
      starts: [{ by: "gone", agentId: "worker", at: 4 }],
      missing: "gone",
    });
  });

  it("ends a chain whose starters loop back on themselves", () => {
    const a = agent("a", { startedByAgentId: "b" });
    const b = agent("b", { startedByAgentId: "a" });

    expect(originTrailOf(a, rows(a, b)).starts).toEqual([
      { by: "b", agentId: "a", taskId: undefined, at: 0 },
    ]);
  });
});

describe("taskOriginTrailOf", () => {
  it("roots a Manager-created task at task.fromMessage instead of the Manager's owner", () => {
    const manager = agent("manager", {
      startedBy: { userId: "dean", name: "Dean" },
      createdAt: 1,
    });

    const from = {
      agentId: "manager",
      chatId: "chat-9",
      how: FROM_MESSAGE_HOW.NAMED,
      requesterUserId: "grace",
    };

    expect(
      taskOriginTrailOf(
        {
          id: "task-1",
          createdAt: 10,
          origin: { actor: DESCRIPTION_ACTOR.AGENT, agentId: "manager" },
          fromMessage: from,
        },
        rows(manager),
      ),
    ).toEqual({
      root: { kind: ORIGIN_ROOT.MESSAGE, from },
      starts: [],
      via: "manager",
      opener: "manager",
      missing: undefined,
    });
  });

  it("preserves a Slack non-member author on task.fromMessage even before the Manager row loads", () => {
    const from = {
      agentId: "manager",
      chatId: "chat-11",
      how: FROM_MESSAGE_HOW.NAMED,
      slackAuthor: { name: "Hunter", picture: "https://avatars.slack-edge.com/hunter.png" },
    };

    expect(
      taskOriginTrailOf(
        {
          id: "task-2",
          createdAt: 12,
          origin: { actor: DESCRIPTION_ACTOR.AGENT, agentId: "manager" },
          fromMessage: from,
        },
        rows(),
      ),
    ).toEqual({
      root: { kind: ORIGIN_ROOT.MESSAGE, from },
      starts: [],
      via: "manager",
      opener: "manager",
      missing: "manager",
    });
  });

  it("roots a task a standing Manager created on an automation's run at the automation", () => {
    const manager = agent("manager", {
      startedBy: { userId: "dean", name: "Dean" },
      startedByAgentId: "chief",
      fromMessage: ASKED,
      createdAt: 1,
    });

    const worker = agent("worker", {
      startedByAgentId: "manager",
      originRun: RUN,
      taskId: "parent",
      createdAt: 60,
    });

    const chief = agent("chief");

    const root = {
      kind: ORIGIN_ROOT.AUTOMATION,
      automationId: "auto-1",
      name: "Sentry alerts",
      started: "manager",
      at: 50,
    };

    const madeBy = (agentId: string) => ({
      id: "task-1",
      createdAt: 55,
      origin: { actor: DESCRIPTION_ACTOR.AGENT, agentId },
      originRun: RUN,
    });

    expect(taskOriginTrailOf(madeBy("manager"), rows(chief, manager))).toMatchObject({
      root,
      starts: [],
      opener: "manager",
    });
    expect(taskOriginTrailOf(madeBy("manager"), rows())).toMatchObject({ root, starts: [] });
    expect(taskOriginTrailOf(madeBy("worker"), rows(manager, worker))).toMatchObject({
      root,
      starts: [{ by: "manager", agentId: "worker" }],
      opener: "worker",
    });
  });

  it("links the parent task when an agent inside another task creates a task", () => {
    const worker = agent("worker", {
      taskId: "parent-task",
      startedBy: { userId: "ada", name: "Ada" },
      createdAt: 3,
    });

    expect(
      taskOriginTrailOf(
        {
          id: "child-task",
          createdAt: 15,
          origin: { actor: DESCRIPTION_ACTOR.AGENT, agentId: "worker" },
        },
        rows(worker),
      ),
    ).toEqual({
      root: {
        kind: ORIGIN_ROOT.PERSON,
        userId: "ada",
        name: "Ada",
        started: "worker",
        at: 3,
      },
      starts: [],
      via: "worker",
      opener: "worker",
      openerTaskId: "parent-task",
      missing: undefined,
    });
  });

  it("prefers task.fromMessage over an earlier startup message on the Manager", () => {
    const chief = agent("chief", { createdAt: 1 });

    const manager = agent("manager", {
      startedByAgentId: "chief",
      fromMessage: {
        agentId: "chief",
        chatId: "chat-startup",
        how: FROM_MESSAGE_HOW.NAMED,
        requesterUserId: "dean",
      },
      createdAt: 2,
    });

    const taskMessage = {
      agentId: "manager",
      chatId: "chat-later",
      how: FROM_MESSAGE_HOW.NAMED,
      requesterUserId: "grace",
    };

    expect(
      taskOriginTrailOf(
        {
          id: "task-later",
          createdAt: 25,
          origin: { actor: DESCRIPTION_ACTOR.AGENT, agentId: "manager" },
          fromMessage: taskMessage,
        },
        rows(chief, manager),
      ),
    ).toEqual({
      root: { kind: ORIGIN_ROOT.MESSAGE, from: taskMessage },
      starts: [],
      via: "manager",
      opener: "manager",
      missing: undefined,
    });
  });

  it("returns undefined for a human-created task with no origin or fromMessage", () => {
    expect(taskOriginTrailOf({ id: "task-3", createdAt: 20 }, rows())).toBeUndefined();
  });
});

describe("originLineOf", () => {
  it("names each agent once after the message, the member, or the agent that started the chain", () => {
    const chief = agent("chief", { startedBy: { userId: "dean", name: "Dean" }, createdAt: 1 });

    const asked = agent("worker", {
      startedByAgentId: "chief",
      taskId: "task-1",
      fromMessage: ASKED,
    });

    const started = agent("worker", { startedByAgentId: "chief", taskId: "task-1" });
    const orphan = agent("worker", { startedByAgentId: "gone", taskId: "task-1" });
    const alone = agent("solo", { startedBy: { userId: "ada", name: "Ada" } });

    expect(originLineOf(originTrailOf(asked, rows(chief, asked)))).toEqual([
      { agentId: "worker", taskId: "task-1" },
    ]);
    expect(originLineOf(originTrailOf(started, rows(chief, started)))).toEqual([
      { agentId: "chief", taskId: undefined },
      { agentId: "worker", taskId: "task-1" },
    ]);
    expect(originLineOf(originTrailOf(orphan, rows(orphan)))).toEqual([
      { agentId: "gone", taskId: undefined },
      { agentId: "worker", taskId: "task-1" },
    ]);
    expect(originLineOf(originTrailOf(alone, rows(alone)))).toEqual([
      { agentId: "solo", taskId: undefined },
    ]);
  });

  it("names the task an agent in another task created this one from", () => {
    const worker = agent("worker", { taskId: "parent", startedBy: { userId: "ada", name: "Ada" } });
    const origin = { actor: DESCRIPTION_ACTOR.AGENT, agentId: "worker" };
    const trail = taskOriginTrailOf({ id: "child", createdAt: 9, origin }, rows(worker));

    expect(trail && originLineOf(trail)).toEqual([{ agentId: "worker", taskId: "parent" }]);
  });
});

describe("slackOriginOf", () => {
  it("marks a Slack guest origin as from Slack even before the chat message loads", () => {
    expect(slackOriginOf({ slackAuthor: { name: "Hunter" } }, undefined)).toEqual({
      fromSlack: true,
      href: undefined,
    });
  });

  it("marks a member's Slack-written message and preserves the Slack permalink", () => {
    expect(
      slackOriginOf(
        {},
        {
          slackWritten: true,
          slackMessageUrl: "https://slack.com/archives/C1/p1",
          slackThreadUrl: "https://slack.com/archives/C1/p0",
        },
      ),
    ).toEqual({
      fromSlack: true,
      href: "https://slack.com/archives/C1/p1",
    });
  });

  it("leaves a non-Slack Manager chat message unmarked", () => {
    expect(slackOriginOf({}, {})).toEqual({ fromSlack: false, href: undefined });
  });
});

describe("taskRequesterOf", () => {
  const names = new Map([
    ["dean", "Dean"],
    ["grace", "Grace"],
  ]);

  const nameOf = (userId: string) => names.get(userId);

  it("prefers fromMessage.slackAuthor over requesterUserId, ownerId, and createdBy", () => {
    expect(
      taskRequesterOf(
        {
          ownerId: "dean",
          createdBy: { userId: "dean", name: "Dean" },
          fromMessage: {
            agentId: "mgr",
            chatId: "c1",
            how: FROM_MESSAGE_HOW.NAMED,
            requesterUserId: "grace",
            slackAuthor: { name: "Hunter" },
          },
        },
        nameOf,
      ),
    ).toEqual({ name: "Hunter", slack: true });
  });

  it("prefers fromMessage.requesterUserId over ownerId and createdBy", () => {
    expect(
      taskRequesterOf(
        {
          ownerId: "dean",
          createdBy: { userId: "dean", name: "Dean" },
          fromMessage: {
            agentId: "mgr",
            chatId: "c1",
            how: FROM_MESSAGE_HOW.NAMED,
            requesterUserId: "grace",
          },
        },
        nameOf,
      ),
    ).toEqual({ name: "Grace", userId: "grace" });
  });

  it("does not fall back to ownerId or a different createdBy when requesterUserId is unresolved", () => {
    expect(
      taskRequesterOf(
        {
          ownerId: "dean",
          createdBy: { userId: "dean", name: "Dean" },
          fromMessage: {
            agentId: "mgr",
            chatId: "c1",
            how: FROM_MESSAGE_HOW.NAMED,
            requesterUserId: "departed-user",
          },
        },
        nameOf,
      ),
    ).toBeUndefined();
  });

  it("falls back to ownerId then createdBy when fromMessage has no requester", () => {
    expect(
      taskRequesterOf(
        {
          ownerId: "dean",
          createdBy: { userId: "old", name: "Old Name" },
        },
        nameOf,
      ),
    ).toEqual({ name: "Dean", userId: "dean" });

    expect(
      taskRequesterOf(
        {
          createdBy: { userId: "old", name: "Old Name" },
        },
        nameOf,
      ),
    ).toEqual({ name: "Old Name", userId: "old" });
  });
});
