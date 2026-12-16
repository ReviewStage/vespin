import {
  MESSAGE_SEARCH_FROM,
  MESSAGE_SEARCH_IN,
  parseMessageSearch,
} from "@repo/features/message-search-query";
import { formatDayRange } from "@repo/features/time-format";
import { expect, test } from "vitest";
import {
  messageSearchChips,
  messageSearchFromPick,
  messageSearchFromWords,
  messageSearchInWords,
  messageSearchWhenRange,
  messageSearchWhenWords,
  withMessageSearchFrom,
  withMessageSearchIn,
  withMessageSearchWhen,
} from "./message-search-view-model.js";

const TODAY = "2026-12-16";

test("operators typed light their chips, and a chip picked writes its operator back into the words", () => {
  const typed = `flaky deploy from:@"Ada Quill" in:acme-42 after:2026-12-01 before:2026-12-15`;
  const chips = messageSearchChips(typed);

  const lit = {
    from: messageSearchFromWords(chips),
    in: messageSearchInWords(chips),
    when: messageSearchWhenWords(chips),
    range: messageSearchWhenRange(chips, TODAY),
    picked:
      chips.fromPick ===
      messageSearchFromPick({ kind: MESSAGE_SEARCH_FROM.MEMBER, name: "ada quill" }),
  };

  const agents = withMessageSearchFrom(typed, { kind: MESSAGE_SEARCH_FROM.AGENTS });
  const inbox = withMessageSearchIn(agents, { kind: MESSAGE_SEARCH_IN.INBOX });
  const cleared = withMessageSearchWhen(withMessageSearchFrom(inbox, undefined), undefined, TODAY);

  expect({
    lit,
    agents,
    inbox: messageSearchInWords(messageSearchChips(inbox)),
    cleared,
    unlit: messageSearchFromWords(messageSearchChips(cleared)),
  }).toEqual({
    lit: {
      from: "From: Ada Quill",
      in: "In: ACME-42",
      when: formatDayRange("2026-12-01", "2026-12-14"),
      range: { from: "2026-12-01", to: "2026-12-14" },
      picked: true,
    },
    agents: "flaky deploy from:agents in:ACME-42 after:2026-12-01 before:2026-12-15",
    inbox: "In: Inbox",
    cleared: "flaky deploy in:inbox",
    unlit: "From",
  });
});

test("a date range picked writes after: and an exclusive before:, leaving before: off a range that runs to today", () => {
  const past = withMessageSearchWhen("retry", { from: "2026-11-01", to: "2026-11-30" }, TODAY);
  const recent = withMessageSearchWhen("retry", { from: "2026-12-10", to: TODAY }, TODAY);
  const onlyAfter = messageSearchChips(recent);

  expect({
    past,
    pastFilters: parseMessageSearch(past).filters,
    recent,
    recentWords: messageSearchWhenWords(onlyAfter),
    recentRange: messageSearchWhenRange(onlyAfter, TODAY),
    beforeWords: messageSearchWhenWords(messageSearchChips("retry before:2026-12-02")),
  }).toEqual({
    past: "retry after:2026-11-01 before:2026-12-01",
    pastFilters: { from: [], in: [], after: "2026-11-01", before: "2026-12-01" },
    recent: "retry after:2026-12-10",
    recentWords: "After Dec 10",
    recentRange: { from: "2026-12-10", to: TODAY },
    beforeWords: "Before Dec 2",
  });
});
