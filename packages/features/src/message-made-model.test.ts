import { describe, expect, test } from "vitest";
import { FROM_MESSAGE_HOW } from "./agent-wire.js";
import {
  MADE_KIND,
  madeCountsWords,
  madeLines,
  madeThreadsAmong,
  madeThreadsIn,
  messagesMade,
} from "./message-made-model.js";

const MANAGER = "manager";
const OTHER_MANAGER = "other-manager";
const HOME = "workspace-home";
const MOVED = "workspace-moved";

function from(agentId: string, chatId: string) {
  return { agentId, chatId, how: FROM_MESSAGE_HOW.NAMED };
}

test("a message shows what it made, an agent on its own task folding into the task", () => {
  const made = messagesMade({
    managerId: MANAGER,
    tasks: [
      { id: "task-ship", workspaceId: HOME, createdAt: 1, fromMessage: from(MANAGER, "ask") },
      {
        id: "task-other",
        workspaceId: HOME,
        createdAt: 2,
        fromMessage: from(OTHER_MANAGER, "ask"),
      },
    ],
    agents: [
      {
        id: "agent-ship",
        workspaceId: HOME,
        taskId: "task-ship",
        createdAt: 3,
        fromMessage: from(MANAGER, "ask"),
      },
      { id: "agent-helper", workspaceId: HOME, taskId: "task-ship", createdAt: 4 },
      {
        id: "agent-solo",
        workspaceId: HOME,
        taskId: null,
        createdAt: 6,
        fromMessage: from(MANAGER, "later"),
      },
      {
        id: "manager-docs",
        workspaceId: HOME,
        taskId: null,
        createdAt: 5,
        fromMessage: from(MANAGER, "later"),
      },
      {
        id: "agent-moved",
        workspaceId: MOVED,
        taskId: "task-ship",
        createdAt: 7,
        fromMessage: from(MANAGER, "later"),
      },
    ],
    pullRequests: [
      { url: "https://github.com/a/b/pull/1", agentId: "agent-helper", taskId: "task-ship" },
      { url: "https://github.com/a/b/pull/1", agentId: "agent-helper", taskId: "task-ship" },
      { url: "https://github.com/a/b/pull/2", agentId: "agent-solo", taskId: null },
      { url: "https://github.com/a/b/pull/3", agentId: "agent-x", taskId: "task-other" },
      { url: "https://github.com/a/b/pull/4", agentId: "agent-moved", taskId: "task-ship" },
    ],
  });

  expect(made).toEqual(
    new Map([
      [
        "ask",
        [
          {
            kind: MADE_KIND.TASK,
            taskId: "task-ship",
            workspaceId: HOME,
            under: [
              { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/1" },
              { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/4" },
            ],
          },
        ],
      ],
      [
        "later",
        [
          { kind: MADE_KIND.AGENT, agentId: "manager-docs", workspaceId: HOME },
          {
            kind: MADE_KIND.AGENT,
            agentId: "agent-solo",
            workspaceId: HOME,
            under: [{ kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/2" }],
          },
          {
            kind: MADE_KIND.AGENT,
            agentId: "agent-moved",
            workspaceId: MOVED,
            under: [{ kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/4" }],
          },
        ],
      ],
    ]),
  );
});

test("a message's workers, tasks and PRs nest under what they work on, came from, or were opened by", () => {
  const made = messagesMade({
    managerId: MANAGER,
    tasks: [
      { id: "task-ship", workspaceId: HOME, createdAt: 1, fromMessage: from(MANAGER, "ask") },
      {
        id: "task-sub",
        workspaceId: HOME,
        createdAt: 4,
        fromMessage: from(MANAGER, "ask"),
        parentTaskId: "task-ship",
      },
      {
        id: "task-aside",
        workspaceId: HOME,
        createdAt: 5,
        fromMessage: from(MANAGER, "ask"),
        creatorAgentId: "agent-scout",
      },
    ],
    agents: [
      {
        id: "agent-ship",
        workspaceId: HOME,
        taskId: "task-ship",
        createdAt: 2,
        fromMessage: from(MANAGER, "ask"),
        startedByAgentId: MANAGER,
      },
      {
        id: "agent-tests",
        workspaceId: HOME,
        taskId: "task-ship",
        createdAt: 3,
        fromMessage: from(MANAGER, "ask"),
        startedByAgentId: "agent-ship",
      },
      {
        id: "agent-sub",
        workspaceId: HOME,
        taskId: "task-sub",
        createdAt: 6,
        fromMessage: from(MANAGER, "ask"),
        startedByAgentId: "agent-ship",
      },
      {
        id: "agent-scout",
        workspaceId: HOME,
        taskId: null,
        createdAt: 7,
        fromMessage: from(MANAGER, "look"),
      },
      {
        id: "agent-scout-helper",
        workspaceId: HOME,
        taskId: null,
        createdAt: 8,
        fromMessage: from(MANAGER, "look"),
        startedByAgentId: "agent-scout",
      },
    ],
    pullRequests: [
      { url: "https://github.com/a/b/pull/1", agentId: "agent-ship", taskId: "task-ship" },
      { url: "https://github.com/a/b/pull/2", agentId: "agent-sub", taskId: "task-sub" },
    ],
  });

  expect(made).toEqual(
    new Map([
      [
        "ask",
        [
          {
            kind: MADE_KIND.TASK,
            taskId: "task-ship",
            workspaceId: HOME,
            under: [
              { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/1" },
              { kind: MADE_KIND.AGENT, agentId: "agent-tests", workspaceId: HOME },
              {
                kind: MADE_KIND.TASK,
                taskId: "task-sub",
                workspaceId: HOME,
                under: [
                  {
                    kind: MADE_KIND.AGENT,
                    agentId: "agent-sub",
                    workspaceId: HOME,
                    under: [{ kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/2" }],
                  },
                ],
              },
            ],
          },
          { kind: MADE_KIND.TASK, taskId: "task-aside", workspaceId: HOME },
        ],
      ],
      [
        "look",
        [
          {
            kind: MADE_KIND.AGENT,
            agentId: "agent-scout",
            workspaceId: HOME,
            under: [{ kind: MADE_KIND.AGENT, agentId: "agent-scout-helper", workspaceId: HOME }],
          },
        ],
      ],
    ]),
  );
});

test("an agent that makes a new parent for its own task folds under that parent, not out of sight", () => {
  const made = messagesMade({
    managerId: MANAGER,
    tasks: [
      {
        id: "task-ship",
        workspaceId: HOME,
        createdAt: 1,
        fromMessage: from(MANAGER, "ask"),
        parentTaskId: "task-epic",
      },
      {
        id: "task-epic",
        workspaceId: HOME,
        createdAt: 3,
        fromMessage: from(MANAGER, "ask"),
        creatorAgentId: "agent-ship",
      },
    ],
    agents: [
      {
        id: "agent-ship",
        workspaceId: HOME,
        taskId: "task-ship",
        createdAt: 2,
        fromMessage: from(MANAGER, "ask"),
      },
    ],
    pullRequests: [],
  });

  expect(made).toEqual(
    new Map([
      [
        "ask",
        [
          {
            kind: MADE_KIND.TASK,
            taskId: "task-epic",
            workspaceId: HOME,
            under: [{ kind: MADE_KIND.TASK, taskId: "task-ship", workspaceId: HOME }],
          },
        ],
      ],
    ]),
  );
});

test("what a thread's reply started rolls up to its root once rolled, and stays the reply's own otherwise", () => {
  const rows = {
    managerId: MANAGER,
    tasks: [
      { id: "task-root", workspaceId: HOME, createdAt: 1, fromMessage: from(MANAGER, "root") },
      {
        id: "task-reply",
        workspaceId: HOME,
        createdAt: 2,
        fromMessage: { ...from(MANAGER, "reply"), threadRoot: "root" },
      },
    ],
    agents: [],
    pullRequests: [],
  };

  const root = { kind: MADE_KIND.TASK, taskId: "task-root", workspaceId: HOME };
  const reply = { kind: MADE_KIND.TASK, taskId: "task-reply", workspaceId: HOME };

  expect(messagesMade(rows)).toEqual(
    new Map([
      ["root", [root]],
      ["reply", [reply]],
    ]),
  );
  expect(messagesMade({ ...rows, rolled: true })).toEqual(new Map([["root", [root, reply]]]));
});

test("a thread joins the message it came from, under what posted it or on its own", () => {
  const thread = (id: string, agentId: string, taskId: string | null, chatId: string) => ({
    id,
    title: `Title of ${id}`,
    workspaceId: HOME,
    createdAt: 5,
    agentId,
    taskId,
    fromMessage: from(chatId === "elsewhere" ? OTHER_MANAGER : MANAGER, chatId),
  });

  const made = messagesMade({
    managerId: MANAGER,
    tasks: [
      { id: "task-ship", workspaceId: HOME, createdAt: 1, fromMessage: from(MANAGER, "ask") },
    ],
    agents: [
      {
        id: "agent-ship",
        workspaceId: HOME,
        taskId: "task-ship",
        createdAt: 2,
        fromMessage: from(MANAGER, "ask"),
      },
    ],
    pullRequests: [
      { url: "https://github.com/a/b/pull/1", agentId: "agent-ship", taskId: "task-ship" },
    ],
    threads: [
      thread("thread-asked", "agent-ship", "task-ship", "ask"),
      thread("thread-own", MANAGER, null, "later"),
      thread("thread-other", "agent-ship", "task-ship", "elsewhere"),
    ],
  });

  expect(made).toEqual(
    new Map([
      [
        "ask",
        [
          {
            kind: MADE_KIND.TASK,
            taskId: "task-ship",
            workspaceId: HOME,
            under: [
              { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/1" },
              {
                kind: MADE_KIND.THREAD,
                itemId: "thread-asked",
                title: "Title of thread-asked",
                agentId: "agent-ship",
                taskId: "task-ship",
                workspaceId: HOME,
              },
            ],
          },
        ],
      ],
      [
        "later",
        [
          {
            kind: MADE_KIND.THREAD,
            itemId: "thread-own",
            title: "Title of thread-own",
            agentId: MANAGER,
            taskId: null,
            workspaceId: HOME,
          },
        ],
      ],
    ]),
  );
});

test("each started task or agent is its own line, followed by the PRs and asks it opened", () => {
  const shipPull = { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/1" } as const;
  const subPull = { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/2" } as const;

  const ask = {
    kind: MADE_KIND.THREAD,
    itemId: "ask",
    title: "Ship it?",
    agentId: "agent-elsewhere",
    taskId: null,
    workspaceId: HOME,
  } as const;

  const subAgent = {
    kind: MADE_KIND.AGENT,
    agentId: "agent-sub",
    workspaceId: HOME,
    under: [subPull],
  } as const;

  const subTask = {
    kind: MADE_KIND.TASK,
    taskId: "task-sub",
    workspaceId: HOME,
    under: [subAgent],
  };

  const shipTask = {
    kind: MADE_KIND.TASK,
    taskId: "task-ship",
    workspaceId: HOME,
    under: [shipPull, subTask],
  } as const;

  expect(madeLines([shipTask, ask], () => true)).toEqual([
    { thing: shipTask, follows: [shipPull] },
    { thing: subTask, follows: [] },
    { thing: subAgent, follows: [subPull] },
    { thing: ask, follows: [] },
  ]);
});

describe("madeCountsWords", () => {
  test("formats singular and plural counts in canonical order", () => {
    expect(
      madeCountsWords([
        { kind: MADE_KIND.PULL_REQUEST, url: "https://github.com/a/b/pull/1" },
        { kind: MADE_KIND.TASK, taskId: "t1", workspaceId: HOME },
        { kind: MADE_KIND.TASK, taskId: "t2", workspaceId: HOME },
        { kind: MADE_KIND.AGENT, agentId: "a1", workspaceId: HOME },
        {
          kind: MADE_KIND.THREAD,
          itemId: "i1",
          title: "Ask",
          agentId: "a1",
          taskId: null,
          workspaceId: HOME,
        },
        {
          kind: MADE_KIND.THREAD,
          itemId: "i2",
          title: "Ask 2",
          agentId: "a1",
          taskId: null,
          workspaceId: HOME,
        },
      ]),
    ).toBe("2 tasks, 1 agent, 1 PR, 2 asks");
  });
});

describe("the threads a Manager's messages made", () => {
  const theirs = {
    id: "ask",
    title: "Which color?",
    postedAt: 1,
    agentId: "agent-1",
    fromMessage: from(MANAGER, "chat"),
  };

  const others = { ...theirs, id: "other", fromMessage: from(OTHER_MANAGER, "chat") };
  const unasked = { ...theirs, id: "unasked", fromMessage: undefined };

  test("are read off the feed with the task each stands on", () => {
    const posted = {
      task: { "task-1": [theirs, others] },
      agents: { "agent-1": [unasked, { ...theirs, id: "loose" }] },
    };

    expect(madeThreadsIn(posted, MANAGER)).toEqual([
      { ...theirs, taskId: "task-1" },
      { ...theirs, id: "loose", taskId: null },
    ]);
    expect(madeThreadsIn(posted, undefined)).toEqual([]);
    expect(madeThreadsIn(undefined, MANAGER)).toEqual([]);
  });

  test("are picked from rows that already name their task", () => {
    const row = { ...theirs, taskId: "task-1" };

    expect(madeThreadsAmong([row, { ...others, taskId: null }], MANAGER)).toEqual([row]);
  });
});
