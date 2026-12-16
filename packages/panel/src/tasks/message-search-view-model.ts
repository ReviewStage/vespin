import { type DayRange, shiftedDay } from "@repo/features/day-range";
import type { MessageHitPlace, OpenedMessageHit } from "@repo/features/message-search-model";
import {
  MESSAGE_SEARCH_FROM,
  MESSAGE_SEARCH_IN,
  type MessageSearchFilters,
  type MessageSearchFrom,
  type MessageSearchIn,
  parseMessageSearch,
  writeMessageSearch,
} from "@repo/features/message-search-query";
import { formatDayRange, formatDayTick } from "@repo/features/time-format";

export const MESSAGE_SEARCH_VIEW_WORDS = {
  TITLE: "Search",
  FIELD: "Search messages",
  PLACEHOLDER: "Search messages, or type from:, in:, after:",
  FROM: "From",
  IN: "In",
  WHEN: "Date",
  ANYONE: "Anyone",
  ANYWHERE: "Anywhere",
  ANY_TIME: "Any time",
  ANY_AGENT: "Any agent",
  INBOX: "Inbox",
  PEOPLE: "People",
  MANAGERS: "Managers",
  TASKS: "Tasks",
  NO_MATCH: "No match",
  SORT: "Sort",
  BEST: "Best match",
  NEWEST: "Newest",
  CLEAR: (chip: string) => `Clear ${chip.toLowerCase()}`,
  EMPTY: "Search your messages",
  EMPTY_LINE:
    "Find words in Manager chats, thread replies, the Inbox, and task descriptions you can open.",
  NONE: "No messages found",
  NONE_LINE: "Try fewer words, or clear a filter.",
  RESULTS: "Messages found",
  SEE_ALL: "See all results",
  SEE_ALL_HEARD: "See all message results in Search",
  after: (day: string) => `After ${day}`,
  before: (day: string) => `Before ${day}`,
} as const;

const WORDS = MESSAGE_SEARCH_VIEW_WORDS;

function noFilters(): MessageSearchFilters {
  return { from: [], in: [], after: undefined, before: undefined };
}

export function messageSearchFromPick(from: MessageSearchFrom): string {
  return writeMessageSearch("", { ...noFilters(), from: [from] }).toLowerCase();
}

export function messageSearchInPick(place: MessageSearchIn): string {
  return writeMessageSearch("", { ...noFilters(), in: [place] }).toLowerCase();
}

function only<Filter>(filters: readonly Filter[]): Filter | undefined {
  return filters.length === 1 ? filters[0] : undefined;
}

export interface MessageSearchChips {
  readonly from: readonly MessageSearchFrom[];
  readonly in: readonly MessageSearchIn[];
  readonly fromPick: string | undefined;
  readonly inPick: string | undefined;
  readonly after: string | undefined;
  readonly before: string | undefined;
}

export function messageSearchChips(typed: string): MessageSearchChips {
  const { filters } = parseMessageSearch(typed);
  const oneFrom = only(filters.from);
  const oneIn = only(filters.in);

  return {
    from: filters.from,
    in: filters.in,
    fromPick: oneFrom === undefined ? undefined : messageSearchFromPick(oneFrom),
    inPick: oneIn === undefined ? undefined : messageSearchInPick(oneIn),
    after: filters.after,
    before: filters.before,
  };
}

function fromName(from: MessageSearchFrom): string {
  return from.kind === MESSAGE_SEARCH_FROM.AGENTS ? WORDS.ANY_AGENT : from.name;
}

function inName(place: MessageSearchIn): string {
  switch (place.kind) {
    case MESSAGE_SEARCH_IN.INBOX:
      return WORDS.INBOX;
    case MESSAGE_SEARCH_IN.TASK:
      return place.key;
    case MESSAGE_SEARCH_IN.MANAGER:
      return place.name;
  }
}

function namedChip<Filter>(
  label: string,
  filters: readonly Filter[],
  name: (filter: Filter) => string,
): string {
  const [first, ...rest] = filters;

  if (first === undefined) return label;
  const more = rest.length === 0 ? "" : ` +${rest.length}`;

  return `${label}: ${name(first)}${more}`;
}

export function messageSearchFromWords(chips: Pick<MessageSearchChips, "from">): string {
  return namedChip(WORDS.FROM, chips.from, fromName);
}

export function messageSearchInWords(chips: Pick<MessageSearchChips, "in">): string {
  return namedChip(WORDS.IN, chips.in, inName);
}

export function messageSearchWhenRange(
  chips: Pick<MessageSearchChips, "after" | "before">,
  today: string,
): DayRange | undefined {
  const { after, before } = chips;

  if (after === undefined && before === undefined) return undefined;
  const last = before === undefined ? today : shiftedDay(before, -1);
  const first = after ?? last;

  return first <= last ? { from: first, to: last } : { from: first, to: first };
}

export function messageSearchWhenWords(
  chips: Pick<MessageSearchChips, "after" | "before">,
): string {
  const { after, before } = chips;

  if (after !== undefined && before !== undefined) {
    const last = shiftedDay(before, -1);

    return formatDayRange(after, last < after ? after : last);
  }

  if (after !== undefined) return WORDS.after(formatDayTick(after));

  return before === undefined ? WORDS.ANY_TIME : WORDS.before(formatDayTick(before));
}

function rewritten(typed: string, change: (filters: MessageSearchFilters) => MessageSearchFilters) {
  const parsed = parseMessageSearch(typed);

  return writeMessageSearch(parsed.text, change(parsed.filters));
}

export function withMessageSearchFrom(typed: string, from: MessageSearchFrom | undefined): string {
  return rewritten(typed, (filters) => ({ ...filters, from: from === undefined ? [] : [from] }));
}

export function withMessageSearchIn(typed: string, place: MessageSearchIn | undefined): string {
  return rewritten(typed, (filters) => ({ ...filters, in: place === undefined ? [] : [place] }));
}

export function withMessageSearchWhen(
  typed: string,
  range: DayRange | undefined,
  today: string,
): string {
  return rewritten(typed, (filters) => ({
    ...filters,
    after: range?.from,
    before: range === undefined || range.to >= today ? undefined : shiftedDay(range.to, 1),
  }));
}

export const MESSAGE_SEARCH_ROW = {
  PLACE: "place",
  HIT: "hit",
} as const;

export type MessageSearchRow =
  | {
      readonly kind: typeof MESSAGE_SEARCH_ROW.PLACE;
      readonly key: string;
      readonly place: MessageHitPlace;
    }
  | {
      readonly kind: typeof MESSAGE_SEARCH_ROW.HIT;
      readonly key: string;
      readonly opened: OpenedMessageHit;
    };

export function messageSearchRows(places: readonly MessageHitPlace[]): readonly MessageSearchRow[] {
  return places.flatMap((place) => [
    {
      kind: MESSAGE_SEARCH_ROW.PLACE,
      key: JSON.stringify([MESSAGE_SEARCH_ROW.PLACE, place.placeId]),
      place,
    },
    ...place.hits.map((opened) => ({
      kind: MESSAGE_SEARCH_ROW.HIT,
      key: JSON.stringify([MESSAGE_SEARCH_ROW.HIT, opened.hit.id]),
      opened,
    })),
  ]);
}
