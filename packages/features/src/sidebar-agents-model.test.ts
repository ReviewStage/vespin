import { expect, it } from "vitest";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent, MANAGER_ROLE } from "./agent-wire.js";
import { agentRowUnread, sidebarAgentList } from "./sidebar-agents-model.js";
import { MANAGER_SORT } from "./workspace-managers-model.js";

const WORKSPACE_ID = "workspace-1";

const READER = { userId: "user-ada", name: "Ada Lovelace" };

const TEAMMATE = { userId: "user-grace", name: "Grace Hopper" };

const SECTION_ID = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

function listed(title: string, at: number, rest: Partial<ListedAgent>): ListedAgent {
  return {
    id: `agent-${title}`,
    taskId: null,
    model: "claude-opus-5-5",
    effort: "high",
    title,
    createdAt: at,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId: WORKSPACE_ID,
    repository: null,
    startedBy: READER,
    ...rest,
  };
}

const MANAGER = { kind: AGENT_KIND.MANAGER } as const;

const CHIEF = listed("chief", 1, { ...MANAGER, managerRole: MANAGER_ROLE.CHIEF_OF_STAFF });

const RELEASE = listed("release", 2, MANAGER);

const DOCS = listed("docs", 3, MANAGER);

const TRIAGE = listed("triage", 4, MANAGER);

const AGENTS = [
  CHIEF,
  RELEASE,
  DOCS,
  TRIAGE,
  listed("invites", 5, { status: AGENT_STATUS.RUNNING, startedByAgentId: RELEASE.id }),
  listed("digest", 6, { status: AGENT_STATUS.RUNNING }),
  listed("settled", 7, {}),
  listed("teammate's", 8, { status: AGENT_STATUS.RUNNING, startedBy: TEAMMATE }),
];

it("stands each agent once: the Chief first, then Pinned, sections, Managers with the agents they hold, and the reader's other open agents", () => {
  const list = sidebarAgentList({
    workspaceId: WORKSPACE_ID,
    agents: AGENTS,
    managers: [RELEASE, DOCS, TRIAGE],
    chief: CHIEF,
    pins: [
      { agentId: DOCS.id, taskId: null, pinnedAt: 10 },
      { agentId: CHIEF.id, taskId: null, pinnedAt: 11 },
    ],
    sections: {
      sections: [{ id: SECTION_ID, workspaceId: WORKSPACE_ID, title: "Experiments", createdAt: 1 }],
      entries: [],
      agentEntries: [{ agentId: TRIAGE.id, sectionId: SECTION_ID, addedAt: 2 }],
    },
    sort: MANAGER_SORT.CREATED,
    taskById: new Map(),
    readerId: READER.userId,
    holds: {
      unread: () => false,
      waiting: new Set(),
      pullRequestOpen: new Set(),
      shown: undefined,
    },
  });

  const titles = (agents: readonly ListedAgent[]) => agents.map((agent) => agent.title);

  expect({
    chief: list.chief?.title,
    pinned: titles(list.pinned),
    sections: list.sections.map(({ section, agents }) => [section.title, titles(agents)]),
    managers: titles(list.managers),
    underRelease: titles(list.byManager.get(RELEASE.id) ?? []),
    other: titles(list.other),
  }).toEqual({
    chief: "chief",
    pinned: ["docs"],
    sections: [["Experiments", ["triage"]]],
    managers: ["release"],
    underRelease: ["invites"],
    other: ["digest"],
  });
});

const ON_TASK = listed("on-task", 9, { taskId: "task-1" });

const MARKED_ON_TASK = listed("marked", 10, { taskId: "task-1", markedUnread: true });

const NOT_STAGED = { watched: undefined, staged: false };

it.each([
  {
    reads: "read while only the agent itself is marked unread",
    agent: MARKED_ON_TASK,
    task: { id: "task-1", changedSinceRead: false },
    place: NOT_STAGED,
    unread: false,
  },
  {
    reads: "unread while its task changed since it was read",
    agent: ON_TASK,
    task: { id: "task-1", changedSinceRead: true },
    place: NOT_STAGED,
    unread: true,
  },
  {
    reads: "read while its changed task is the one being watched",
    agent: ON_TASK,
    task: { id: "task-1", changedSinceRead: true },
    place: { watched: "task-1", staged: false },
    unread: false,
  },
  {
    reads: "read while staged, its task marked unread",
    agent: ON_TASK,
    task: { id: "task-1", markedUnread: true, changedSinceRead: true },
    place: { watched: undefined, staged: true },
    unread: false,
  },
])("an agent's row reads $reads", ({ agent, task, place, unread }) => {
  expect(agentRowUnread(agent, task, place)).toBe(unread);
});
