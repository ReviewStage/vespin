import type { ListedAgent } from "./agent-wire.js";
import { automationTriggerText } from "./automation-list-model.js";
import type { AutomationSummary } from "./automation-wire.js";
import {
  holderName,
  type InboxAnyHolder,
  type InboxListed,
  type InboxSearch,
  READING_INBOX,
  SEARCHING_OLDER_INBOX,
} from "./inbox-list-model.js";
import { agentName } from "./model-label.js";
import { storedTitle } from "./plain-words.js";
import { PRODUCT_NAME } from "./product-name.js";
import { type SearchSubject, searchHit } from "./search-score.js";
import { searchTokens } from "./search-tokens.js";
import { searchedTasks } from "./task-tree-model.js";
import type { TaskSummary } from "./task-wire.js";
import { countWords, loadingWords, type Noun, TERM } from "./words.js";
import { taskKey } from "./workspace-key.js";
import type { WorkspaceMember } from "./workspace-wire.js";

export const SEARCH_FOUND_KIND = {
  AGENTS: "agents",
  INBOX: "inbox",
  TASKS: "tasks",
} as const;

export type SearchFoundKind = (typeof SEARCH_FOUND_KIND)[keyof typeof SEARCH_FOUND_KIND];

export const SEARCH_SECTION = {
  AGENTS: SEARCH_FOUND_KIND.AGENTS,
  INBOX: SEARCH_FOUND_KIND.INBOX,
  MESSAGES: "messages",
  SETTINGS: "settings",
  AUTOMATIONS: "automations",
  TASKS: SEARCH_FOUND_KIND.TASKS,
  PEOPLE: "people",
} as const;

export type SearchSection = (typeof SEARCH_SECTION)[keyof typeof SEARCH_SECTION];

export const SEARCH_FOUND_TITLE = {
  [SEARCH_SECTION.AGENTS]: "Agents",
  [SEARCH_SECTION.INBOX]: "Activity",
  [SEARCH_SECTION.MESSAGES]: "Messages",
  [SEARCH_SECTION.SETTINGS]: "Settings",
  [SEARCH_SECTION.AUTOMATIONS]: "Automations",
  [SEARCH_SECTION.TASKS]: "Tasks",
  [SEARCH_SECTION.PEOPLE]: "People",
} as const satisfies Record<SearchSection, string>;

export const SEARCH_SCOPE = {
  ALL: "all",
  AGENTS: SEARCH_SECTION.AGENTS,
  INBOX: SEARCH_SECTION.INBOX,
  MESSAGES: SEARCH_SECTION.MESSAGES,
  SETTINGS: SEARCH_SECTION.SETTINGS,
  AUTOMATIONS: SEARCH_SECTION.AUTOMATIONS,
  TASKS: SEARCH_SECTION.TASKS,
  PEOPLE: SEARCH_SECTION.PEOPLE,
} as const;

export type SearchScope = (typeof SEARCH_SCOPE)[keyof typeof SEARCH_SCOPE];

export const SEARCH_SCOPE_TITLE = {
  [SEARCH_SCOPE.ALL]: "All",
  [SEARCH_SCOPE.AGENTS]: SEARCH_FOUND_TITLE[SEARCH_SECTION.AGENTS],
  [SEARCH_SCOPE.INBOX]: SEARCH_FOUND_TITLE[SEARCH_SECTION.INBOX],
  [SEARCH_SCOPE.MESSAGES]: SEARCH_FOUND_TITLE[SEARCH_SECTION.MESSAGES],
  [SEARCH_SCOPE.SETTINGS]: SEARCH_FOUND_TITLE[SEARCH_SECTION.SETTINGS],
  [SEARCH_SCOPE.AUTOMATIONS]: SEARCH_FOUND_TITLE[SEARCH_SECTION.AUTOMATIONS],
  [SEARCH_SCOPE.TASKS]: SEARCH_FOUND_TITLE[SEARCH_SECTION.TASKS],
  [SEARCH_SCOPE.PEOPLE]: SEARCH_FOUND_TITLE[SEARCH_SECTION.PEOPLE],
} as const satisfies Record<SearchScope, string>;

export function sectionScope(section: SearchSection): SearchScope | undefined {
  return Object.values(SEARCH_SCOPE).find((scope) => scope === section);
}

const SCOPE_ROWS = {
  ALL: 5,
  KIND: 50,
} as const;

const ALL_ROWS = {
  [SEARCH_SECTION.TASKS]: SCOPE_ROWS.ALL,
  [SEARCH_SECTION.INBOX]: SCOPE_ROWS.ALL,
  [SEARCH_SECTION.MESSAGES]: 3,
  [SEARCH_SECTION.AGENTS]: SCOPE_ROWS.ALL,
  [SEARCH_SECTION.PEOPLE]: SCOPE_ROWS.ALL,
  [SEARCH_SECTION.AUTOMATIONS]: SCOPE_ROWS.ALL,
  [SEARCH_SECTION.SETTINGS]: SCOPE_ROWS.ALL,
} as const satisfies Record<SearchSection, number>;

function searchSectionRows(section: SearchSection, scope: SearchScope): number {
  return scope === SEARCH_SCOPE.ALL ? ALL_ROWS[section] : scope === section ? SCOPE_ROWS.KIND : 0;
}

const SEARCH_EVERYTHING = `Search ${PRODUCT_NAME}`;

export function searchPlaceholder(scope: SearchScope): string {
  return scope === SEARCH_SCOPE.ALL
    ? SEARCH_EVERYTHING
    : `Search ${SEARCH_SCOPE_TITLE[scope].toLowerCase()}`;
}

export const SHOW_ALL = "Show all";

const SEARCH_FOUND_NOUN = {
  [SEARCH_SECTION.TASKS]: TERM.TASK,
  [SEARCH_SECTION.INBOX]: {
    one: `Activity ${TERM.INBOX_ITEM.one}`,
    many: `Activity ${TERM.INBOX_ITEM.many}`,
  },
  [SEARCH_SECTION.MESSAGES]: { one: "message", many: "messages" },
  [SEARCH_SECTION.AGENTS]: TERM.AGENT,
  [SEARCH_SECTION.PEOPLE]: TERM.MEMBER,
  [SEARCH_SECTION.AUTOMATIONS]: TERM.AUTOMATION,
  [SEARCH_SECTION.SETTINGS]: { one: "settings page", many: "settings pages" },
} as const satisfies Record<SearchSection, Noun>;

export function showAllHeard(kind: SearchSection, total: number): string {
  return `${SHOW_ALL} ${countWords(total, SEARCH_FOUND_NOUN[kind])}`;
}

export function shownOfWords(shown: number, total: number): string {
  return `Showing ${shown} of ${total}.`;
}

export interface SearchReads {
  readonly inboxReading: boolean;
  readonly inboxSearching: boolean;
  readonly tasksReading: boolean;
  readonly agentsReading: boolean;
  readonly peopleReading: boolean;
  readonly automationsReading: boolean;
  readonly settingsReading: boolean;
  readonly messagesReading: boolean;
}

const ALL_READING_ORDER = [
  SEARCH_SECTION.TASKS,
  SEARCH_SECTION.AGENTS,
  SEARCH_SECTION.PEOPLE,
  SEARCH_SECTION.AUTOMATIONS,
  SEARCH_SECTION.INBOX,
  SEARCH_SECTION.SETTINGS,
  SEARCH_SECTION.MESSAGES,
] as const satisfies readonly SearchSection[];

export function searchReadingWords(reads: SearchReads, scope: SearchScope): string | undefined {
  switch (scope) {
    case SEARCH_SCOPE.PEOPLE:
      return reads.peopleReading ? loadingWords("the members") : undefined;
    case SEARCH_SCOPE.AUTOMATIONS:
      return reads.automationsReading ? loadingWords("the automations") : undefined;
    case SEARCH_SCOPE.INBOX:
      if (reads.inboxReading) return READING_INBOX;

      return reads.inboxSearching ? SEARCHING_OLDER_INBOX : undefined;
    case SEARCH_SCOPE.TASKS:
      return reads.tasksReading ? loadingWords("your tasks") : undefined;
    case SEARCH_SCOPE.AGENTS:
      return reads.agentsReading ? loadingWords("the agents") : undefined;
    case SEARCH_SCOPE.SETTINGS:
      return reads.settingsReading ? loadingWords("settings") : undefined;
    case SEARCH_SCOPE.MESSAGES:
      return reads.messagesReading ? loadingWords("the messages") : undefined;
    case SEARCH_SCOPE.ALL:
      if (reads.inboxReading) return READING_INBOX;

      return ALL_READING_ORDER.map((section) => searchReadingWords(reads, section)).find(
        (words) => words !== undefined,
      );
  }
}

const SEARCH_RESULT_NOUN = { one: "result", many: "results" } as const satisfies Noun;

export const SEARCH_TYPE_WORDS = { TYPE: "Type" } as const;

export function searchTallyWords(count: number): string {
  return countWords(count, SEARCH_RESULT_NOUN, { grouped: true });
}

export function searchMessagesForWords(query: string): string {
  return `Search messages for "${query.trim()}"`;
}

export type FoundByKind<Task, Item, Agent, Person, Automation, Setting, Message = never> = {
  readonly [SEARCH_SECTION.TASKS]: readonly Task[];
  readonly [SEARCH_SECTION.INBOX]: readonly Item[];
  readonly [SEARCH_SECTION.MESSAGES]?: readonly Message[];
  readonly [SEARCH_SECTION.AGENTS]: readonly Agent[];
  readonly [SEARCH_SECTION.PEOPLE]: readonly Person[];
  readonly [SEARCH_SECTION.AUTOMATIONS]: readonly Automation[];
  readonly [SEARCH_SECTION.SETTINGS]: readonly Setting[];
};

export function scopedFound<Task, Item, Agent, Person, Automation, Setting, Message = never>(
  found: FoundByKind<Task, Item, Agent, Person, Automation, Setting, Message>,
  scope: SearchScope,
): FoundByKind<Task, Item, Agent, Person, Automation, Setting, Message> {
  const cut = <Row>(rows: readonly Row[], section: SearchSection) =>
    rows.slice(0, searchSectionRows(section, scope));

  return {
    [SEARCH_SECTION.TASKS]: cut(found[SEARCH_SECTION.TASKS], SEARCH_SECTION.TASKS),
    [SEARCH_SECTION.INBOX]: cut(found[SEARCH_SECTION.INBOX], SEARCH_SECTION.INBOX),
    [SEARCH_SECTION.MESSAGES]: cut(found[SEARCH_SECTION.MESSAGES] ?? [], SEARCH_SECTION.MESSAGES),
    [SEARCH_SECTION.AGENTS]: cut(found[SEARCH_SECTION.AGENTS], SEARCH_SECTION.AGENTS),
    [SEARCH_SECTION.PEOPLE]: cut(found[SEARCH_SECTION.PEOPLE], SEARCH_SECTION.PEOPLE),
    [SEARCH_SECTION.AUTOMATIONS]: cut(
      found[SEARCH_SECTION.AUTOMATIONS],
      SEARCH_SECTION.AUTOMATIONS,
    ),
    [SEARCH_SECTION.SETTINGS]: cut(found[SEARCH_SECTION.SETTINGS], SEARCH_SECTION.SETTINGS),
  };
}

export function rankedBySearch<Item>(
  items: readonly Item[],
  query: string,
  subjectOf: (item: Item) => SearchSubject,
): readonly Item[] {
  return items
    .flatMap((item) => {
      const score = searchHit(subjectOf(item), query)?.score;

      return score === undefined ? [] : [{ item, score }];
    })
    .sort((first, second) => second.score - first.score)
    .map((each) => each.item);
}

export function searchDrawn<Item>(ranked: readonly Item[]): readonly Item[] {
  return ranked.slice(0, SCOPE_ROWS.KIND);
}

export interface SearchFoundTasks {
  readonly found: readonly TaskSummary[];
  readonly drawn: readonly TaskSummary[];
}

export function searchFoundTasks(input: {
  readonly tasks: readonly TaskSummary[];
  readonly workspaceId: string | undefined;
  readonly workspaceName: string | undefined;
  readonly query: string;
}): SearchFoundTasks {
  const { query, workspaceName } = input;

  const found = rankedBySearch(
    searchedTasks({ ...input, tokens: searchTokens(query) }),
    query,
    (task) => taskSearchSubject(task, workspaceName),
  );

  return { found, drawn: searchDrawn(found) };
}

function taskSearchSubject(task: TaskSummary, workspaceName: string | undefined): SearchSubject {
  const key =
    workspaceName === undefined || task.number === undefined
      ? undefined
      : taskKey(workspaceName, task.number);

  return {
    label: task.name,
    lines: [task.repository, key].filter((line): line is string => line != null && line !== ""),
    key,
  };
}

export function inboxSearchSubject(
  { holder, item }: InboxListed<InboxAnyHolder>,
  wordsOf: InboxSearch["wordsOf"],
): SearchSubject {
  return {
    label: storedTitle(item.title),
    lines: [holderName(holder)],
    keywords: wordsOf(item),
  };
}

export function agentSearchSubject(
  agent: ListedAgent,
  taskName: string | undefined,
): SearchSubject {
  return {
    label: agentName(agent),
    lines: [taskName, agent.repository].filter(
      (line): line is string => line != null && line !== "",
    ),
  };
}

export function memberSearchSubject(member: WorkspaceMember): SearchSubject {
  return { label: member.name, lines: [member.email] };
}

export function automationSearchSubject(automation: AutomationSummary, now: number): SearchSubject {
  return {
    label: automation.name,
    lines: [
      automationTriggerText(automation.trigger, automation.repositories ?? [], now),
      automation.taskName,
    ].filter((line): line is string => line != null && line !== ""),
  };
}
