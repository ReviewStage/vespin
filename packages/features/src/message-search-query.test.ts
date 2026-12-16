import { Option, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  MESSAGE_SEARCH_FROM,
  MESSAGE_SEARCH_IN,
  MESSAGE_SEARCH_OPERATOR,
  MESSAGE_SEARCH_SORT,
  MESSAGE_SEARCH_TERM,
  messageSearchAsked,
  messageSearchFiltersSchema,
  messageSearchWords,
  parseMessageSearch,
  writeMessageSearch,
} from "./message-search-query.js";

describe("the message search query", () => {
  it("splits free text from each operator, keeping phrases, exclusions, and keys whole", () => {
    const parsed = parseMessageSearch(
      `"merge queue" retry -timeout from:@"Ada Quill" from:agents in:acme-42 in:inbox in:"Chief of Staff" after:2026-12-01 before:2026-12-15 search-expressions.ts`,
    );

    expect(parsed.text).toBe(`"merge queue" retry -timeout search-expressions.ts`);
    expect(parsed.filters).toEqual({
      from: [
        { kind: MESSAGE_SEARCH_FROM.MEMBER, name: "Ada Quill" },
        { kind: MESSAGE_SEARCH_FROM.AGENTS },
      ],
      in: [
        { kind: MESSAGE_SEARCH_IN.TASK, key: "ACME-42" },
        { kind: MESSAGE_SEARCH_IN.INBOX },
        { kind: MESSAGE_SEARCH_IN.MANAGER, name: "Chief of Staff" },
      ],
      after: "2026-12-01",
      before: "2026-12-15",
    });
  });

  it("spans each term so an operator typed can light its chip", () => {
    const query = `flaky from:@ada in:"Release Manager" deploy`;
    const { terms } = parseMessageSearch(query);

    expect(terms.map((term) => query.slice(term.start, term.end))).toEqual([
      "flaky",
      "from:@ada",
      `in:"Release Manager"`,
      "deploy",
    ]);
    expect(terms.map((term) => term.kind)).toEqual([
      MESSAGE_SEARCH_TERM.TEXT,
      MESSAGE_SEARCH_TERM.OPERATOR,
      MESSAGE_SEARCH_TERM.OPERATOR,
      MESSAGE_SEARCH_TERM.TEXT,
    ]);
  });

  it("reads a quoted value as a name, and leaves an unfinished or malformed operator unread", () => {
    const parsed = parseMessageSearch(
      `in:"inbox" from:"agents" from: after:2026-02-30 before:soon`,
    );

    expect(parsed.filters).toEqual({
      from: [{ kind: MESSAGE_SEARCH_FROM.AGENT, name: "agents" }],
      in: [{ kind: MESSAGE_SEARCH_IN.MANAGER, name: "inbox" }],
      after: undefined,
      before: undefined,
    });
    expect(parsed.text).toBe("");
    expect(
      parsed.terms.flatMap((term) =>
        term.kind === MESSAGE_SEARCH_TERM.OPERATOR && !term.read ? [term.operator] : [],
      ),
    ).toEqual([
      MESSAGE_SEARCH_OPERATOR.FROM,
      MESSAGE_SEARCH_OPERATOR.AFTER,
      MESSAGE_SEARCH_OPERATOR.BEFORE,
    ]);
  });

  it("writes what it reads back the same", () => {
    const filters = {
      from: [
        { kind: MESSAGE_SEARCH_FROM.MEMBER, name: "Ada Quill" },
        { kind: MESSAGE_SEARCH_FROM.AGENT, name: "agents" },
        { kind: MESSAGE_SEARCH_FROM.AGENT, name: "Pilot" },
      ],
      in: [
        { kind: MESSAGE_SEARCH_IN.TASK, key: "ACME-42" },
        { kind: MESSAGE_SEARCH_IN.MANAGER, name: "ACME-7" },
        { kind: MESSAGE_SEARCH_IN.MANAGER, name: "Inbox" },
        { kind: MESSAGE_SEARCH_IN.INBOX },
      ],
      after: "2026-12-01",
      before: undefined,
    };

    const written = writeMessageSearch(`"merge queue" retry`, filters);

    expect(written).toBe(
      `"merge queue" retry from:@"Ada Quill" from:"agents" from:Pilot in:ACME-42 in:"ACME-7" in:"Inbox" in:inbox after:2026-12-01`,
    );
    expect(parseMessageSearch(written).text).toBe(`"merge queue" retry`);
    expect(parseMessageSearch(written).filters).toEqual(filters);

    const inbox = {
      from: [],
      in: [{ kind: MESSAGE_SEARCH_IN.INBOX }],
      after: undefined,
      before: undefined,
    };

    const unfinished = writeMessageSearch(`"merge queue`, inbox);

    expect(unfinished).toBe(`in:inbox "merge queue`);
    expect(parseMessageSearch(unfinished).text).toBe(`"merge queue`);
    expect(parseMessageSearch(unfinished).filters).toEqual(inbox);
  });

  it("asks for nothing without two characters of text or a from: or in:, and takes dates in the member's zone", () => {
    expect(messageSearchAsked("a", "UTC")).toBeUndefined();
    expect(messageSearchAsked("after:2026-12-01", "UTC")).toBeUndefined();
    expect(messageSearchAsked("x".repeat(201), "UTC")).toBeUndefined();

    expect(
      messageSearchAsked(
        "in:ACME-42 after:2026-12-01 before:2026-12-02",
        "America/New_York",
        MESSAGE_SEARCH_SORT.NEWEST,
      ),
    ).toEqual({
      query: "",
      filters: JSON.stringify({
        in: [{ kind: MESSAGE_SEARCH_IN.TASK, key: "ACME-42" }],
        after: Date.parse("2026-12-01T05:00:00Z"),
        before: Date.parse("2026-12-02T05:00:00Z"),
      }),
      sort: MESSAGE_SEARCH_SORT.NEWEST,
    });

    expect(messageSearchAsked("in:inbox after:2018-11-04", "America/Sao_Paulo")).toEqual({
      query: "",
      filters: JSON.stringify({
        in: [{ kind: MESSAGE_SEARCH_IN.INBOX }],
        after: Date.parse("2018-11-04T03:00:00Z"),
      }),
    });
    expect(messageSearchAsked("retry before:1969-12-31", "UTC")).toEqual({
      query: "retry",
      filters: JSON.stringify({ before: Date.parse("1969-12-31T00:00:00Z") }),
    });
    expect(messageSearchAsked("flaky deploy", "UTC")).toEqual({ query: "flaky deploy" });
    expect(messageSearchAsked("flaky", "UTC", MESSAGE_SEARCH_SORT.BEST, "workspace-acme")).toEqual({
      query: "flaky",
      workspaceId: "workspace-acme",
    });
  });

  it("reads at most ten of each filter, leaving the rest unread rather than refusing the search", () => {
    const typed = Array.from({ length: 12 }, (_, n) => `from:@member${n}`).join(" ");
    const parsed = parseMessageSearch(`${typed} from:@member0`);

    expect(parsed.filters.from).toHaveLength(10);
    expect(
      parsed.terms.flatMap((term) =>
        term.kind === MESSAGE_SEARCH_TERM.OPERATOR ? [term.read] : [],
      ),
    ).toEqual([...Array.from({ length: 12 }, (_, n) => n < 10), true]);
    expect(messageSearchAsked(typed, "UTC")?.filters).toBeDefined();
  });

  it("refuses a date no clock can name", () => {
    const decoded = Schema.decodeUnknownOption(messageSearchFiltersSchema);

    expect(Option.isSome(decoded({ after: 8_640_000_000_000_000 }))).toBe(true);
    expect(Option.isNone(decoded({ after: 8_640_000_000_000_001 }))).toBe(true);
    expect(Option.isSome(decoded({ before: -8_640_000_000_000_000 }))).toBe(true);
    expect(Option.isNone(decoded({ before: -8_640_000_000_000_001 }))).toBe(true);
  });

  it("matches the last bare word as a prefix while typing, and no number, key, file, phrase, or exclusion", () => {
    expect(messageSearchWords("flaky depl")).toEqual({
      whole: "flaky depl",
      rest: "flaky",
      prefix: "depl",
      excludes: false,
    });
    expect(messageSearchWords("-timeout depl")).toEqual({
      whole: "-timeout depl",
      rest: "-timeout",
      prefix: "depl",
      excludes: true,
    });

    for (const whole of [
      "flaky 42",
      "flaky ACME-42",
      "flaky notes.ts",
      `flaky "deploy"`,
      "ios or mob",
      "ios OR mobile dep",
    ]) {
      expect(messageSearchWords(whole)).toEqual({
        whole,
        rest: whole,
        prefix: undefined,
        excludes: false,
      });
    }

    expect(messageSearchWords("flaky -deploy")).toEqual({
      whole: "flaky -deploy",
      rest: "flaky -deploy",
      prefix: undefined,
      excludes: true,
    });
  });
});
