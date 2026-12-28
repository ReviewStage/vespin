import { DateTime, Option, Schema } from "effect";
import { dayOf, dayStart } from "./day-range.js";
import type { KeptMessageHitsFollow } from "./message-search-live.js";
import { typedTaskKeyOf } from "./workspace-key.js";

export const MESSAGE_SEARCH_QUERY_BOUNDS = {
  MIN_CHARS: 2,
  MAX_CHARS: 200,
  MAX_NAME_CHARS: 200,
  MAX_FILTERS: 10,
} as const;

export const MESSAGE_SEARCH_OPERATOR = {
  FROM: "from",
  IN: "in",
  AFTER: "after",
  BEFORE: "before",
} as const;

type MessageSearchOperator = (typeof MESSAGE_SEARCH_OPERATOR)[keyof typeof MESSAGE_SEARCH_OPERATOR];

export const MESSAGE_SEARCH_FROM = {
  MEMBER: "member",
  AGENTS: "agents",
  AGENT: "agent",
} as const;

export const MESSAGE_SEARCH_IN = {
  TASK: "task",
  MANAGER: "manager",
  INBOX: "inbox",
} as const;

export const MESSAGE_SEARCH_SORT = {
  BEST: "best",
  NEWEST: "newest",
} as const;

export type MessageSearchSort = (typeof MESSAGE_SEARCH_SORT)[keyof typeof MESSAGE_SEARCH_SORT];

export const MESSAGE_SEARCH_TERM = {
  TEXT: "text",
  OPERATOR: "operator",
} as const;

const nameSchema = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(MESSAGE_SEARCH_QUERY_BOUNDS.MAX_NAME_CHARS),
);

const messageSearchFromSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal(MESSAGE_SEARCH_FROM.MEMBER), name: nameSchema }),
  Schema.Struct({ kind: Schema.Literal(MESSAGE_SEARCH_FROM.AGENTS) }),
  Schema.Struct({ kind: Schema.Literal(MESSAGE_SEARCH_FROM.AGENT), name: nameSchema }),
]);

export type MessageSearchFrom = typeof messageSearchFromSchema.Type;

const messageSearchInSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal(MESSAGE_SEARCH_IN.TASK), key: nameSchema }),
  Schema.Struct({ kind: Schema.Literal(MESSAGE_SEARCH_IN.MANAGER), name: nameSchema }),
  Schema.Struct({ kind: Schema.Literal(MESSAGE_SEARCH_IN.INBOX) }),
]);

export type MessageSearchIn = typeof messageSearchInSchema.Type;

const LATEST_INSTANT = 8_640_000_000_000_000;

const instantSchema = Schema.Int.check(
  Schema.isGreaterThanOrEqualTo(-LATEST_INSTANT),
  Schema.isLessThanOrEqualTo(LATEST_INSTANT),
);

export const messageSearchFiltersSchema = Schema.Struct({
  from: Schema.optionalKey(
    Schema.Array(messageSearchFromSchema).check(
      Schema.isMaxLength(MESSAGE_SEARCH_QUERY_BOUNDS.MAX_FILTERS),
    ),
  ),
  in: Schema.optionalKey(
    Schema.Array(messageSearchInSchema).check(
      Schema.isMaxLength(MESSAGE_SEARCH_QUERY_BOUNDS.MAX_FILTERS),
    ),
  ),
  after: Schema.optionalKey(instantSchema),
  before: Schema.optionalKey(instantSchema),
});

export type MessageSearchWireFilters = typeof messageSearchFiltersSchema.Type;

export const messageSearchSortSchema = Schema.Literals(Object.values(MESSAGE_SEARCH_SORT));

export interface MessageSearchFilters {
  readonly from: readonly MessageSearchFrom[];
  readonly in: readonly MessageSearchIn[];
  readonly after: string | undefined;
  readonly before: string | undefined;
}

type MessageSearchTerm =
  | {
      readonly kind: typeof MESSAGE_SEARCH_TERM.TEXT;
      readonly start: number;
      readonly end: number;
      readonly text: string;
    }
  | {
      readonly kind: typeof MESSAGE_SEARCH_TERM.OPERATOR;
      readonly start: number;
      readonly end: number;
      readonly operator: MessageSearchOperator;
      readonly value: string;
      readonly read: boolean;
    };

export interface ParsedMessageSearch {
  readonly text: string;
  readonly filters: MessageSearchFilters;
  readonly terms: readonly MessageSearchTerm[];
}

const OPERATORS: ReadonlySet<string> = new Set(Object.values(MESSAGE_SEARCH_OPERATOR));

const OPERATOR_AT = /^([a-z]+):/iu;

const WHITESPACE = /\s/u;

const QUOTE = '"';

const MEMBER_MARK = "@";

const DAY = /^\d{4}-\d{2}-\d{2}$/u;

const BARE_VALUE = /^[^\s"]+$/u;

const PREFIXED_WORD = /^\p{L}[\p{L}\p{N}_]*$/u;

const OR_WORD = "or";

interface ReadValue {
  readonly value: string;
  readonly quoted: boolean;
  readonly member: boolean;
  readonly end: number;
}

function skipWhitespace(query: string, from: number): number {
  let at = from;

  while (at < query.length && WHITESPACE.test(query.charAt(at))) at += 1;

  return at;
}

function quotedEnd(query: string, from: number): number {
  const closing = query.indexOf(QUOTE, from);

  return closing === -1 ? query.length : closing + 1;
}

function textEnd(query: string, from: number): number {
  let at = from;

  while (at < query.length && !WHITESPACE.test(query.charAt(at))) {
    at = query.charAt(at) === QUOTE ? quotedEnd(query, at + 1) : at + 1;
  }

  return at;
}

function readValue(query: string, from: number): ReadValue {
  const member = query.charAt(from) === MEMBER_MARK;
  const start = member ? from + 1 : from;

  if (query.charAt(start) === QUOTE) {
    const end = quotedEnd(query, start + 1);
    const closed = query.charAt(end - 1) === QUOTE && end - 1 > start;

    return {
      value: query.slice(start + 1, closed ? end - 1 : end).trim(),
      quoted: true,
      member,
      end,
    };
  }

  let end = start;

  while (end < query.length && !WHITESPACE.test(query.charAt(end))) end += 1;

  return { value: query.slice(start, end), quoted: false, member, end };
}

function isOperator(word: string): word is MessageSearchOperator {
  return OPERATORS.has(word);
}

function realDay(value: string): string | undefined {
  if (!DAY.test(value)) return undefined;
  const start = dayStart(value);

  return Number.isNaN(start.getTime()) || dayOf(start) !== value ? undefined : value;
}

function fromOf(read: ReadValue): MessageSearchFrom | undefined {
  if (read.value === "") return undefined;

  if (read.member) return { kind: MESSAGE_SEARCH_FROM.MEMBER, name: read.value };

  if (!read.quoted && read.value.toLowerCase() === MESSAGE_SEARCH_FROM.AGENTS)
    return { kind: MESSAGE_SEARCH_FROM.AGENTS };

  return { kind: MESSAGE_SEARCH_FROM.AGENT, name: read.value };
}

function inOf(read: ReadValue): MessageSearchIn | undefined {
  if (read.value === "" || read.member) return undefined;

  if (!read.quoted && read.value.toLowerCase() === MESSAGE_SEARCH_IN.INBOX)
    return { kind: MESSAGE_SEARCH_IN.INBOX };

  if (!read.quoted && typedTaskKeyOf(read.value)?.prefix !== undefined)
    return { kind: MESSAGE_SEARCH_IN.TASK, key: read.value.toUpperCase() };

  return { kind: MESSAGE_SEARCH_IN.MANAGER, name: read.value };
}

interface FiltersBuilt {
  from: MessageSearchFrom[];
  in: MessageSearchIn[];
  after: string | undefined;
  before: string | undefined;
}

function added<Filter extends { readonly kind: string }>(
  filters: Filter[],
  filter: Filter,
): boolean {
  if (filters.some((other) => JSON.stringify(other) === JSON.stringify(filter))) return true;

  if (filters.length >= MESSAGE_SEARCH_QUERY_BOUNDS.MAX_FILTERS) return false;
  filters.push(filter);

  return true;
}

function applied(filters: FiltersBuilt, operator: MessageSearchOperator, read: ReadValue): boolean {
  switch (operator) {
    case MESSAGE_SEARCH_OPERATOR.FROM: {
      const from = fromOf(read);

      return from !== undefined && added(filters.from, from);
    }

    case MESSAGE_SEARCH_OPERATOR.IN: {
      const place = inOf(read);

      return place !== undefined && added(filters.in, place);
    }

    case MESSAGE_SEARCH_OPERATOR.AFTER:
    case MESSAGE_SEARCH_OPERATOR.BEFORE: {
      const day = read.member || read.quoted ? undefined : realDay(read.value);

      if (day === undefined) return false;
      filters[operator] = day;

      return true;
    }
  }
}

export function parseMessageSearch(query: string): ParsedMessageSearch {
  const terms: MessageSearchTerm[] = [];
  const filters: FiltersBuilt = { from: [], in: [], after: undefined, before: undefined };
  let at = skipWhitespace(query, 0);

  while (at < query.length) {
    const named = OPERATOR_AT.exec(query.slice(at));
    const operator = named?.[1]?.toLowerCase();

    if (named !== null && operator !== undefined && isOperator(operator)) {
      const read = readValue(query, at + named[0].length);

      terms.push({
        kind: MESSAGE_SEARCH_TERM.OPERATOR,
        start: at,
        end: read.end,
        operator,
        value: read.value,
        read: applied(filters, operator, read),
      });
      at = skipWhitespace(query, read.end);
    } else {
      const end = textEnd(query, at);

      terms.push({ kind: MESSAGE_SEARCH_TERM.TEXT, start: at, end, text: query.slice(at, end) });
      at = skipWhitespace(query, end);
    }
  }

  const text = terms
    .flatMap((term) => (term.kind === MESSAGE_SEARCH_TERM.TEXT ? [term.text] : []))
    .join(" ");

  return {
    text,
    filters,
    terms,
  };
}

function writtenName(name: string, readsBare: (bare: string) => boolean): string {
  const plain = name.replaceAll(QUOTE, "").trim();

  return BARE_VALUE.test(plain) && readsBare(plain) ? plain : `${QUOTE}${plain}${QUOTE}`;
}

function writtenFrom(from: MessageSearchFrom): string {
  switch (from.kind) {
    case MESSAGE_SEARCH_FROM.MEMBER:
      return `${MESSAGE_SEARCH_OPERATOR.FROM}:${MEMBER_MARK}${writtenName(from.name, () => true)}`;
    case MESSAGE_SEARCH_FROM.AGENTS:
      return `${MESSAGE_SEARCH_OPERATOR.FROM}:${MESSAGE_SEARCH_FROM.AGENTS}`;
    case MESSAGE_SEARCH_FROM.AGENT:
      return `${MESSAGE_SEARCH_OPERATOR.FROM}:${writtenName(
        from.name,
        (bare) =>
          !bare.startsWith(MEMBER_MARK) && bare.toLowerCase() !== MESSAGE_SEARCH_FROM.AGENTS,
      )}`;
  }
}

function writtenIn(place: MessageSearchIn): string {
  switch (place.kind) {
    case MESSAGE_SEARCH_IN.TASK:
      return `${MESSAGE_SEARCH_OPERATOR.IN}:${place.key}`;
    case MESSAGE_SEARCH_IN.INBOX:
      return `${MESSAGE_SEARCH_OPERATOR.IN}:${MESSAGE_SEARCH_IN.INBOX}`;
    case MESSAGE_SEARCH_IN.MANAGER:
      return `${MESSAGE_SEARCH_OPERATOR.IN}:${writtenName(
        place.name,
        (bare) =>
          !bare.startsWith(MEMBER_MARK) &&
          bare.toLowerCase() !== MESSAGE_SEARCH_IN.INBOX &&
          typedTaskKeyOf(bare)?.prefix === undefined,
      )}`;
  }
}

export function writeMessageSearch(text: string, filters: MessageSearchFilters): string {
  const kept = parseMessageSearch(text).text;

  const operators = [
    ...filters.from.map(writtenFrom),
    ...filters.in.map(writtenIn),
    ...(filters.after === undefined ? [] : [`${MESSAGE_SEARCH_OPERATOR.AFTER}:${filters.after}`]),
    ...(filters.before === undefined
      ? []
      : [`${MESSAGE_SEARCH_OPERATOR.BEFORE}:${filters.before}`]),
  ];

  const quotes = kept.split(QUOTE).length - 1;
  const parts = quotes % 2 === 0 ? [kept, ...operators] : [...operators, kept];

  return parts.filter((part) => part !== "").join(" ");
}

function scopesMessageSearch(filters: MessageSearchFilters): boolean {
  return filters.from.length > 0 || filters.in.length > 0;
}

export function searchesMessageText(text: string): boolean {
  return text.trim().length >= MESSAGE_SEARCH_QUERY_BOUNDS.MIN_CHARS;
}

function isMessageSearchable(parsed: ParsedMessageSearch): boolean {
  return searchesMessageText(parsed.text) || scopesMessageSearch(parsed.filters);
}

function dayStartIn(day: string, zone: string): number | undefined {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);

  return Option.getOrUndefined(
    Option.map(
      DateTime.makeZoned(
        { year, month, day: date },
        { timeZone: zone, adjustForTimeZone: true, disambiguation: "compatible" },
      ),
      DateTime.toEpochMillis,
    ),
  );
}

function messageSearchFiltersWire(
  filters: MessageSearchFilters,
  zone: string,
): MessageSearchWireFilters {
  const after = filters.after === undefined ? undefined : dayStartIn(filters.after, zone);
  const before = filters.before === undefined ? undefined : dayStartIn(filters.before, zone);

  return {
    ...(filters.from.length === 0 ? undefined : { from: filters.from }),
    ...(filters.in.length === 0 ? undefined : { in: filters.in }),
    ...(after === undefined ? undefined : { after }),
    ...(before === undefined ? undefined : { before }),
  };
}

export interface MessageSearchAsked {
  readonly query: string;
  readonly filters?: string;
  readonly sort?: MessageSearchSort;
  readonly workspaceId?: string;
}

const encodeFilters = Schema.encodeSync(Schema.fromJsonString(messageSearchFiltersSchema));

export function messageSearchAsked(
  typed: string,
  zone: string,
  sort: MessageSearchSort = MESSAGE_SEARCH_SORT.BEST,
  workspaceId?: string,
): MessageSearchAsked | undefined {
  if (typed.length > MESSAGE_SEARCH_QUERY_BOUNDS.MAX_CHARS) return undefined;
  const parsed = parseMessageSearch(typed);

  if (!isMessageSearchable(parsed)) return undefined;
  const filters = messageSearchFiltersWire(parsed.filters, zone);

  return {
    query: parsed.text,
    ...(Object.keys(filters).length === 0 ? undefined : { filters: encodeFilters(filters) }),
    ...(sort === MESSAGE_SEARCH_SORT.BEST ? undefined : { sort }),
    ...(workspaceId === undefined ? undefined : { workspaceId }),
  };
}

export interface MessageSearchWords {
  readonly whole: string;
  readonly rest: string;
  readonly prefix: string | undefined;
  readonly excludes: boolean;
}

const EXCLUDE = "-";

export function messageSearchWords(text: string): MessageSearchWords {
  const whole = text.trim();

  const words = parseMessageSearch(whole).terms.flatMap((term) =>
    term.kind === MESSAGE_SEARCH_TERM.TEXT ? [term] : [],
  );

  const last = words.at(-1);
  const excludes = words.some((word) => word.text.length > 1 && word.text.startsWith(EXCLUDE));

  if (
    last === undefined ||
    !PREFIXED_WORD.test(last.text) ||
    words.some((word) => word.text.toLowerCase() === OR_WORD)
  ) {
    return { whole, rest: whole, prefix: undefined, excludes };
  }

  return { whole, rest: whole.slice(0, last.start).trim(), prefix: last.text, excludes };
}

export function keptHitsAsked(
  asked: MessageSearchAsked | undefined,
): KeptMessageHitsFollow | undefined {
  return asked?.workspaceId === undefined || asked.filters !== undefined
    ? undefined
    : { workspaceId: asked.workspaceId, query: asked.query };
}
