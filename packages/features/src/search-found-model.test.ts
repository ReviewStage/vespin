import { describe, expect, it } from "vitest";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "./agent-wire.js";
import {
  agentSearchSubject,
  rankedBySearch,
  SEARCH_SCOPE,
  SEARCH_SECTION,
  type SearchReads,
  scopedFound,
  searchFoundTasks,
  searchReadingWords,
} from "./search-found-model.js";
import type { TaskSummary } from "./task-wire.js";

function task(name: string, updatedAt: number): TaskSummary {
  return {
    id: name,
    workspaceId: "workspace",
    name,
    createdAt: updatedAt,
    updatedAt,
    repository: null,
  };
}

describe("searchFoundTasks", () => {
  it("draws the best match of a one-letter query even when it is the least recent of many", () => {
    const busy = Array.from({ length: 60 }, (_, n) => task(`Fix sessions ${n}`, 1_000 + n));
    const best = task("Sync cursor", 1);

    const { found, drawn } = searchFoundTasks({
      tasks: [...busy, best],
      workspaceId: "workspace",
      workspaceName: undefined,
      query: "s",
    });

    expect(found).toHaveLength(61);
    expect(drawn[0]?.name).toBe("Sync cursor");
  });
});

describe("agentSearchSubject", () => {
  const MANAGER: ListedAgent = {
    id: "manager",
    taskId: null,
    model: "claude-opus-5-5",
    effort: "high",
    title: "Performance",
    kind: AGENT_KIND.MANAGER,
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId: "workspace",
    repository: null,
    startedBy: { userId: "user-ada", name: "Ada Lovelace" },
  };

  it.each([
    { personalName: "Alex", query: "Alex", found: true },
    { personalName: "Alex", query: "Performance", found: true },
    { personalName: "Alex", query: "Alex Performance", found: true },
    { personalName: "Alex", query: "Grace", found: false },
    { personalName: null, query: "Performance", found: true },
    { personalName: null, query: "Alex", found: false },
    { personalName: undefined, query: "Performance", found: true },
    { personalName: undefined, query: "Alex", found: false },
  ])(
    "finds a Performance Manager named $personalName by $query: $found",
    ({ personalName, query, found }) => {
      const manager = {
        ...MANAGER,
        ...(personalName === undefined ? undefined : { personalName }),
      };

      const ranked = rankedBySearch([manager], query, (agent) =>
        agentSearchSubject(agent, undefined),
      );

      expect(ranked).toEqual(found ? [manager] : []);
    },
  );
});

describe("scopedFound", () => {
  it("shows the top three messages in All and up to fifty in Messages", () => {
    const rows = Array.from({ length: 60 }, (_, n) => n);

    const found = {
      [SEARCH_SECTION.TASKS]: rows,
      [SEARCH_SECTION.INBOX]: [],
      [SEARCH_SECTION.MESSAGES]: rows,
      [SEARCH_SECTION.AGENTS]: [],
      [SEARCH_SECTION.PEOPLE]: [],
      [SEARCH_SECTION.AUTOMATIONS]: [],
      [SEARCH_SECTION.SETTINGS]: [],
    };

    const all = scopedFound(found, SEARCH_SCOPE.ALL);
    const messages = scopedFound(found, SEARCH_SCOPE.MESSAGES);

    expect(all[SEARCH_SECTION.MESSAGES]).toEqual([0, 1, 2]);
    expect(all[SEARCH_SECTION.TASKS]).toHaveLength(5);
    expect(messages[SEARCH_SECTION.MESSAGES]).toHaveLength(50);
    expect(messages[SEARCH_SECTION.TASKS]).toEqual([]);
  });
});

describe("searchReadingWords", () => {
  const READ: SearchReads = {
    inboxReading: false,
    inboxSearching: false,
    tasksReading: false,
    agentsReading: false,
    peopleReading: false,
    automationsReading: false,
    settingsReading: false,
    messagesReading: false,
  };

  it.each([
    [SEARCH_SCOPE.INBOX, { inboxReading: true }],
    [SEARCH_SCOPE.INBOX, { inboxSearching: true }],
    [SEARCH_SCOPE.TASKS, { tasksReading: true }],
    [SEARCH_SCOPE.AGENTS, { agentsReading: true }],
    [SEARCH_SCOPE.PEOPLE, { peopleReading: true }],
    [SEARCH_SCOPE.AUTOMATIONS, { automationsReading: true }],
    [SEARCH_SCOPE.SETTINGS, { settingsReading: true }],
    [SEARCH_SCOPE.MESSAGES, { messagesReading: true }],
  ])("says All is loading while only %s is, by %o", (scope, reading) => {
    const reads = { ...READ, ...reading };
    const words = searchReadingWords(reads, scope);

    expect(words).toBeDefined();
    expect(searchReadingWords(reads, SEARCH_SCOPE.ALL)).toBe(words);
  });

  it("says All is searching older Inbox items only after the first reads", () => {
    const older = { ...READ, inboxSearching: true };

    expect(searchReadingWords({ ...older, automationsReading: true }, SEARCH_SCOPE.ALL)).toBe(
      "Loading the automations",
    );

    expect(searchReadingWords(older, SEARCH_SCOPE.ALL)).toBe("Searching older items…");
    expect(searchReadingWords(READ, SEARCH_SCOPE.ALL)).toBeUndefined();
  });
});
