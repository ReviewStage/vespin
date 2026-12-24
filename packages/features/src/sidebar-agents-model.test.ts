import { expect, it } from "vitest";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent, MANAGER_ROLE } from "./agent-wire.js";
import {
  agentRowUnread,
  managerDrawnOpen,
  sameSidebarAgents,
  shownUnderFold,
  sidebarAgentList,
  sidebarAgentListUnread,
  sidebarExpandState,
  withRevealsHeld,
} from "./sidebar-agents-model.js";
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

it("stands each agent once: the Chief first, then Pinned, sections, Managers with the agents they hold, and the reader's other unarchived agents", () => {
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
    other: ["settled", "digest"],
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

it("reports whether every or no Manager holding nested agents is expanded", () => {
  const byManager = new Map<string, readonly ListedAgent[]>([
    [RELEASE.id, [listed("invites", 5, { startedByAgentId: RELEASE.id })]],
    [DOCS.id, [listed("guide", 6, { startedByAgentId: DOCS.id })]],
  ]);

  expect(sidebarExpandState(new Map(), () => false)).toEqual({
    holding: [],
    everyOpen: true,
    noneOpen: true,
  });

  expect(sidebarExpandState(byManager, () => false)).toEqual({
    holding: [RELEASE.id, DOCS.id],
    everyOpen: false,
    noneOpen: true,
  });

  expect(sidebarExpandState(byManager, (id) => id === RELEASE.id)).toEqual({
    holding: [RELEASE.id, DOCS.id],
    everyOpen: false,
    noneOpen: false,
  });

  expect(sidebarExpandState(byManager, () => true)).toEqual({
    holding: [RELEASE.id, DOCS.id],
    everyOpen: true,
    noneOpen: false,
  });
});

it("hands a sidebar press its shown agent only where a fold would hide the agent's row", () => {
  const invites = listed("invites", 5, { startedByAgentId: RELEASE.id });
  const guide = listed("guide", 6, { startedByAgentId: DOCS.id });

  const byManager = new Map<string, readonly ListedAgent[]>([
    [RELEASE.id, [invites]],
    [DOCS.id, [guide]],
  ]);

  const opened = (id: string) => id === RELEASE.id;

  const under = (shown: string | undefined, groupFolded = false) =>
    shownUnderFold({ shown, byManager, managerOpened: opened, groupFolded });

  expect(under(undefined)).toBeUndefined();
  expect(under(RELEASE.id)).toBeUndefined();
  expect(under(invites.id)).toBeUndefined();
  expect(under("an-agent-of-no-manager")).toBeUndefined();
  expect(under(guide.id)).toBe(guide.id);
  expect(under(invites.id, true)).toBe(invites.id);
  expect(under(RELEASE.id, true)).toBe(RELEASE.id);
});

it("narrows a sidebar list to unread agents while keeping Chief of Staff and Managers holding unread nested agents", () => {
  const list = sidebarAgentList({
    workspaceId: WORKSPACE_ID,
    agents: AGENTS,
    managers: [RELEASE, DOCS, TRIAGE],
    chief: CHIEF,
    pins: [{ agentId: DOCS.id, taskId: null, pinnedAt: 10 }],
    sections: {
      sections: [{ id: SECTION_ID, workspaceId: WORKSPACE_ID, title: "Experiments", createdAt: 1 }],
      entries: [],
      agentEntries: [{ agentId: TRIAGE.id, sectionId: SECTION_ID, addedAt: 2 }],
    },
    sort: MANAGER_SORT.CREATED,
    taskById: new Map(),
    readerId: READER.userId,
  });

  const unreadIds = new Set(["agent-invites", "agent-digest"]);
  const filtered = sidebarAgentListUnread(list, (agent) => unreadIds.has(agent.id));

  expect({
    chief: filtered.chief?.title,
    pinned: filtered.pinned.map((agent) => agent.title),
    sections: filtered.sections.map(({ section }) => section.title),
    managers: filtered.managers.map((agent) => agent.title),
    underRelease: (filtered.byManager.get(RELEASE.id) ?? []).map((agent) => agent.title),
    other: filtered.other.map((agent) => agent.title),
  }).toEqual({
    chief: "chief",
    pinned: [],
    sections: [],
    managers: ["release"],
    underRelease: ["invites"],
    other: ["digest"],
  });
});

it("opens a Manager to reveal the agent shown under it until that Manager is folded over the same agent", () => {
  const nested = [{ id: "agent-invites" }];
  const held = withRevealsHeld(undefined, "agent-invites", ["release"]);

  expect(
    [
      { stored: false, shown: "agent-invites", held: undefined },
      { stored: false, shown: "agent-invites", held },
      { stored: false, shown: "agent-invites", held: { ...held, shown: "agent-other" } },
      { stored: true, shown: "agent-invites", held },
      { stored: false, shown: undefined, held: undefined },
    ].map((each) => managerDrawnOpen({ ...each, managerId: "release", nested })),
  ).toEqual([true, false, true, true, false]);
});

it("keeps a Manager open to reveal the shown agent while another one is folded", () => {
  const shown = "agent-invites";
  const docsFolded = withRevealsHeld(undefined, shown, ["docs"]);

  const releaseOpen = (held: typeof docsFolded) =>
    managerDrawnOpen({
      managerId: "release",
      stored: false,
      nested: [{ id: shown }],
      shown,
      held,
    });

  expect(releaseOpen(docsFolded)).toBe(true);
  expect(releaseOpen(withRevealsHeld(docsFolded, shown, ["release"]))).toBe(false);
});

it("keeps a sidebar list standing through a move its rows draw for themselves, and not through one that regroups or reorders it", () => {
  const settled = listed("settled", 7, { runStartedAt: 7, settledAt: 9 });
  const running = listed("running", 8, { status: AGENT_STATUS.RUNNING, runStartedAt: 8 });
  const standing = [RELEASE, settled, running];

  const swapped = (at: number, agent: ListedAgent) =>
    standing.map((each, index) => (index === at ? agent : each));

  expect(
    sameSidebarAgents(standing, swapped(1, { ...settled, runStartedAt: 8, title: "renamed" })),
  ).toBe(true);
  expect(sameSidebarAgents(standing, swapped(2, { ...running, runStartedAt: 9 }))).toBe(false);
  expect(
    sameSidebarAgents(standing, swapped(1, { ...settled, status: AGENT_STATUS.RUNNING })),
  ).toBe(false);
  expect(
    sameSidebarAgents(standing, swapped(1, { ...settled, startedByAgentId: RELEASE.id })),
  ).toBe(false);
  expect(sameSidebarAgents(standing, swapped(0, { ...RELEASE, title: "renamed" }))).toBe(false);
  expect(sameSidebarAgents(standing, standing.slice(0, 2))).toBe(false);
});
