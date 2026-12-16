import {
  MESSAGE_SEARCH_FROM,
  MESSAGE_SEARCH_IN,
  MESSAGE_SEARCH_OPERATOR,
  MESSAGE_SEARCH_SORT,
  MESSAGE_SEARCH_TERM,
  type MessageSearchFilters,
  type MessageSearchFrom,
  type MessageSearchIn,
  type MessageSearchSort,
  parseMessageSearch,
  writeMessageSearch,
} from "./message-search-query.js";

export const MESSAGE_FILTER_WORDS = {
  FILTERS: "Message filters",
  FROM: "From",
  IN: "In",
  SORT: "Sort",
  ANYONE: "Anyone",
  AGENTS: "Agents",
  ANYWHERE: "Anywhere",
  INBOX: "Inbox",
} as const;

export const MESSAGE_SORT_WORDS = {
  [MESSAGE_SEARCH_SORT.BEST]: "Best match",
  [MESSAGE_SEARCH_SORT.NEWEST]: "Newest",
} as const satisfies Record<MessageSearchSort, string>;

interface MessageFilterChoice {
  readonly label: string;
  readonly on: boolean;
  readonly typed: string;
}

export interface MessageFilterMenu {
  readonly title: string;
  readonly label: string;
  readonly set: boolean;
  readonly choices: readonly MessageFilterChoice[];
}

export interface MessageFilterNames {
  readonly members: readonly string[];
  readonly managers: readonly string[];
}

const NAME_PART = ": ";

function sameName(first: string, second: string): boolean {
  return first.toLocaleLowerCase() === second.toLocaleLowerCase();
}

function fromName(from: MessageSearchFrom): string {
  return from.kind === MESSAGE_SEARCH_FROM.AGENTS ? MESSAGE_FILTER_WORDS.AGENTS : from.name;
}

function inName(place: MessageSearchIn): string {
  switch (place.kind) {
    case MESSAGE_SEARCH_IN.INBOX:
      return MESSAGE_FILTER_WORDS.INBOX;
    case MESSAGE_SEARCH_IN.MANAGER:
      return place.name;
    case MESSAGE_SEARCH_IN.TASK:
      return place.key;
  }
}

function sameFrom(first: MessageSearchFrom, second: MessageSearchFrom): boolean {
  if (first.kind === MESSAGE_SEARCH_FROM.AGENTS || second.kind === MESSAGE_SEARCH_FROM.AGENTS)
    return first.kind === second.kind;

  return first.kind === second.kind && sameName(first.name, second.name);
}

function sameIn(first: MessageSearchIn, second: MessageSearchIn): boolean {
  return first.kind === second.kind && sameName(inName(first), inName(second));
}

function chipLabel(title: string, names: readonly string[]): string {
  const [only] = names;

  if (only === undefined) return title;

  return names.length === 1 ? `${title}${NAME_PART}${only}` : `${title}${NAME_PART}${names.length}`;
}

const NO_FILTERS: MessageSearchFilters = { from: [], in: [], after: undefined, before: undefined };

function rewritten(
  typed: string,
  operator: typeof MESSAGE_SEARCH_OPERATOR.FROM | typeof MESSAGE_SEARCH_OPERATOR.IN,
  picked: Partial<MessageSearchFilters>,
): string {
  const kept = parseMessageSearch(typed).terms.flatMap((term) =>
    term.kind === MESSAGE_SEARCH_TERM.OPERATOR && term.operator === operator
      ? []
      : [typed.slice(term.start, term.end)],
  );

  return [...kept, writeMessageSearch("", { ...NO_FILTERS, ...picked })]
    .filter((part) => part !== "")
    .join(" ");
}

export function messageFromMenu(typed: string, names: MessageFilterNames): MessageFilterMenu {
  const { filters } = parseMessageSearch(typed);

  const offered: readonly MessageSearchFrom[] = [
    { kind: MESSAGE_SEARCH_FROM.AGENTS },
    ...names.members.map((name) => ({ kind: MESSAGE_SEARCH_FROM.MEMBER, name })),
    ...names.managers.map((name) => ({ kind: MESSAGE_SEARCH_FROM.AGENT, name })),
  ];

  const choice = (label: string, from: readonly MessageSearchFrom[]): MessageFilterChoice => ({
    label,
    on:
      from.length === filters.from.length &&
      from.every((each) => filters.from.some((held) => sameFrom(each, held))),
    typed: rewritten(typed, MESSAGE_SEARCH_OPERATOR.FROM, { from }),
  });

  return {
    title: MESSAGE_FILTER_WORDS.FROM,
    label: chipLabel(MESSAGE_FILTER_WORDS.FROM, filters.from.map(fromName)),
    set: filters.from.length > 0,
    choices: [
      choice(MESSAGE_FILTER_WORDS.ANYONE, []),
      ...offered.map((from) => choice(fromName(from), [from])),
    ],
  };
}

export function messageInMenu(
  typed: string,
  names: Pick<MessageFilterNames, "managers">,
): MessageFilterMenu {
  const { filters } = parseMessageSearch(typed);

  const offered: readonly MessageSearchIn[] = [
    { kind: MESSAGE_SEARCH_IN.INBOX },
    ...names.managers.map((name) => ({ kind: MESSAGE_SEARCH_IN.MANAGER, name })),
  ];

  const choice = (label: string, places: readonly MessageSearchIn[]): MessageFilterChoice => ({
    label,
    on:
      places.length === filters.in.length &&
      places.every((each) => filters.in.some((held) => sameIn(each, held))),
    typed: rewritten(typed, MESSAGE_SEARCH_OPERATOR.IN, { in: places }),
  });

  return {
    title: MESSAGE_FILTER_WORDS.IN,
    label: chipLabel(MESSAGE_FILTER_WORDS.IN, filters.in.map(inName)),
    set: filters.in.length > 0,
    choices: [
      choice(MESSAGE_FILTER_WORDS.ANYWHERE, []),
      ...offered.map((place) => choice(inName(place), [place])),
    ],
  };
}
