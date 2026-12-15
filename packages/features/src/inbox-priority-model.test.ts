import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { type InboxRow, inboxRowOf } from "./inbox-digest.js";
import {
  PRIORITY_GROUP,
  PRIORITY_RANK_WAIT_MS,
  type PriorityLaid,
  priorityAwaited,
  priorityBannerWords,
  priorityHandled,
  priorityLaid,
  priorityNoted,
  priorityOpened,
  priorityRecent,
  priorityReprioritized,
} from "./inbox-priority-model.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_PRIORITY_TIER,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxPriority,
  type InboxPriorityTier,
  type InboxStatus,
  inboxItemSchema,
} from "./inbox-wire.js";

const NOW = 1_000_000;

const FIRST_RANKING = "0b6f3c2e-4d1a-4e8b-9c7f-1a2b3c4d5e01";

const SECOND_RANKING = "0b6f3c2e-4d1a-4e8b-9c7f-1a2b3c4d5e02";

const AGENT = "7a2d3b5f-2c0e-4d8f-8b63-4e9f1a5c8d22";

function uuid(name: string): string {
  const hex = [...name].map((char) => char.charCodeAt(0).toString(16)).join("");

  return `00000000-0000-4000-8000-${hex.padStart(12, "0").slice(-12)}`;
}

interface Rank {
  readonly tier: InboxPriorityTier;
  readonly position: number;
  readonly ranking?: string;
  readonly bundle?: string;
}

function rank({ tier, position, ranking = FIRST_RANKING, bundle }: Rank): InboxPriority {
  const priority: InboxPriority = {
    rankingId: ranking,
    rankedAt: ranking === FIRST_RANKING ? 100 : 200,
    position,
    tier,
    reason: `Reason ${String(position)}`,
  };

  return bundle === undefined ? priority : { ...priority, bundle };
}

interface Asked {
  readonly at?: number;
  readonly settledAt?: number;
  readonly status?: InboxStatus;
  readonly priority?: InboxPriority;
  readonly askId?: string;
  readonly options?: readonly string[];
  readonly remindAt?: number;
}

function row(name: string, asked: Asked = {}): InboxRow {
  const at = asked.at ?? 10;
  const options = asked.options ?? ["Yes", "No"];

  const item: InboxItem = {
    id: uuid(name),
    agentId: AGENT,
    key: name,
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: name,
    needsReply: true,
    status: asked.status ?? INBOX_STATUS.OPEN,
    postedAt: at,
    updatedAt: at,
    thread: [
      {
        id: asked.askId ?? uuid(`ask-${name}`),
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Which one?",
        createdAt: at,
        ask: {
          type: INBOX_ASK.DECIDE,
          options: options.map((label) => ({ label })),
          status:
            (asked.status ?? INBOX_STATUS.OPEN) === INBOX_STATUS.OPEN
              ? INBOX_ASK_STATUS.OPEN
              : INBOX_ASK_STATUS.ANSWERED,
        },
      },
    ],
  };

  const ranked: InboxItem =
    asked.priority === undefined ? item : { ...item, priority: asked.priority };

  const settled: InboxItem =
    asked.settledAt === undefined ? ranked : { ...ranked, settledAt: asked.settledAt };

  return inboxRowOf(
    asked.remindAt === undefined ? settled : { ...settled, remindAt: asked.remindAt },
  );
}

function drawn(laid: PriorityLaid<InboxRow>) {
  return laid.sections.map((section) => ({
    group: section.group,
    cards: section.cards.map((card) => ({
      titles: card.rows.map((each) => each.title),
      rank: card.rank,
      reason: card.priority?.reason,
    })),
  }));
}

const ranked = [
  row("later-a", { priority: rank({ tier: INBOX_PRIORITY_TIER.LATER, position: 3 }) }),
  row("next-a", { priority: rank({ tier: INBOX_PRIORITY_TIER.NEXT, position: 2 }) }),
  row("now-b", { priority: rank({ tier: INBOX_PRIORITY_TIER.NOW, position: 1 }) }),
  row("now-a", { priority: rank({ tier: INBOX_PRIORITY_TIER.NOW, position: 0 }) }),
];

describe("the Priority order", () => {
  it("draws Now, Not ranked yet, Next and Later in Chief of Staff's order, unranked asks newest first with no reason or rank", () => {
    const rows = [...ranked, row("unranked-old", { at: 5 }), row("unranked-new", { at: 50 })];

    expect(drawn(priorityLaid(priorityOpened(rows, NOW), rows, NOW))).toEqual([
      {
        group: PRIORITY_GROUP.NOW,
        cards: [
          { titles: ["now-a"], rank: 1, reason: "Reason 0" },
          { titles: ["now-b"], rank: 2, reason: "Reason 1" },
        ],
      },
      {
        group: PRIORITY_GROUP.UNRANKED,
        cards: [
          { titles: ["unranked-new"], rank: undefined, reason: undefined },
          { titles: ["unranked-old"], rank: undefined, reason: undefined },
        ],
      },
      { group: PRIORITY_GROUP.NEXT, cards: [{ titles: ["next-a"], rank: 3, reason: "Reason 2" }] },
      {
        group: PRIORITY_GROUP.LATER,
        cards: [{ titles: ["later-a"], rank: 4, reason: "Reason 3" }],
      },
    ]);
  });

  it("reads an item ranked only in an older ranking as not ranked yet", () => {
    const rows = [
      row("current", {
        priority: rank({ tier: INBOX_PRIORITY_TIER.NEXT, position: 0, ranking: SECOND_RANKING }),
      }),
      row("stale", { priority: rank({ tier: INBOX_PRIORITY_TIER.NOW, position: 0 }) }),
    ];

    expect(
      priorityLaid(priorityOpened(rows, NOW), rows, NOW).sections.map((each) => each.group),
    ).toEqual([PRIORITY_GROUP.UNRANKED, PRIORITY_GROUP.NEXT]);
  });

  it("moves no card while open: an answered card stays where it was as a handled stub, a snoozed card leaves, and a new ask only raises the banner", () => {
    const state = priorityOpened(ranked, NOW);

    const live = [
      row("later-a", { priority: rank({ tier: INBOX_PRIORITY_TIER.LATER, position: 3 }) }),
      row("next-a", { status: INBOX_STATUS.ANSWERED }),
      row("now-b", {
        priority: rank({ tier: INBOX_PRIORITY_TIER.NOW, position: 1 }),
        remindAt: NOW + 60_000,
      }),
      row("now-a", { priority: rank({ tier: INBOX_PRIORITY_TIER.NOW, position: 0 }) }),
      row("arrived-1", { at: 90 }),
      row("arrived-2", { at: 91 }),
    ];

    const laid = priorityLaid(state, live, NOW);

    expect(
      laid.sections.flatMap((each) =>
        each.cards.map((card) => ({
          key: card.key,
          handled: card.handled,
          rank: card.rank,
          reason: card.priority?.reason,
        })),
      ),
    ).toEqual([
      { key: uuid("now-a"), handled: false, rank: 1, reason: "Reason 0" },
      { key: uuid("next-a"), handled: true, rank: undefined, reason: undefined },
      { key: uuid("later-a"), handled: false, rank: 2, reason: "Reason 3" },
    ]);
    expect(laid.banner).toBeDefined();
    expect(priorityBannerWords(laid.banner ?? { newAsks: 0, reranked: false, ranked: true })).toBe(
      "2 new asks since Chief of Staff ranked this",
    );
  });

  it("keeps the order it opened on when Chief of Staff re-ranks, and says so", () => {
    const state = priorityOpened(ranked, NOW);

    const reranked = [
      row("now-a", {
        priority: rank({ tier: INBOX_PRIORITY_TIER.LATER, position: 1, ranking: SECOND_RANKING }),
      }),
      row("later-a", {
        priority: rank({ tier: INBOX_PRIORITY_TIER.NOW, position: 0, ranking: SECOND_RANKING }),
      }),
    ];

    const laid = priorityLaid(state, reranked, NOW);

    expect(drawn(laid)).toEqual([
      { group: PRIORITY_GROUP.NOW, cards: [{ titles: ["now-a"], rank: 1, reason: "Reason 0" }] },
      {
        group: PRIORITY_GROUP.LATER,
        cards: [{ titles: ["later-a"], rank: 2, reason: "Reason 3" }],
      },
    ]);
    expect(laid.banner).toEqual({ newAsks: 0, reranked: true, ranked: true });
    expect(priorityBannerWords({ newAsks: 0, reranked: true, ranked: true })).toBe(
      "Chief of Staff re-ranked",
    );
  });

  it("counts a new ask on a card already drawn, keeping the card where it is", () => {
    const one = [row("now-a", { priority: rank({ tier: INBOX_PRIORITY_TIER.NOW, position: 0 }) })];

    const asked = [
      row("now-a", {
        priority: rank({ tier: INBOX_PRIORITY_TIER.NOW, position: 0 }),
        askId: uuid("second-ask"),
      }),
    ];

    const laid = priorityLaid(priorityOpened(one, NOW), asked, NOW);

    expect(laid.sections.flatMap((each) => each.cards.map((card) => card.key))).toEqual([
      uuid("now-a"),
    ]);
    expect(laid.banner?.newAsks).toBe(1);
  });

  it("says only how many asks are new when nothing was ranked yet", () => {
    expect(priorityBannerWords({ newAsks: 1, reranked: false, ranked: false })).toBe("1 new ask");
  });
});

describe("handled stubs", () => {
  const answered = ranked.map((each) =>
    each.title === "next-a" ? row("next-a", { status: INBOX_STATUS.ANSWERED }) : each,
  );

  const stubs = (laid: PriorityLaid<InboxRow>) =>
    laid.sections.flatMap((each) =>
      each.cards.filter((card) => card.handled).map((card) => card.key),
    );

  it("clears when Re-prioritize lays the list again", () => {
    expect(stubs(priorityLaid(priorityOpened(ranked, NOW), answered, NOW))).toEqual([
      uuid("next-a"),
    ]);
    expect(stubs(priorityLaid(priorityReprioritized(answered, NOW), answered, NOW))).toEqual([]);
  });

  it("clears when Priority opens again", () => {
    expect(stubs(priorityLaid(priorityOpened(answered, NOW), answered, NOW))).toEqual([]);
    expect(priorityRecent(priorityOpened(answered, NOW), answered, NOW)).not.toContainEqual(
      expect.objectContaining({ handled: true }),
    );
  });
});

describe("the Handled list", () => {
  it("lists every answered or closed item newest handled first, whatever Priority opened on", () => {
    const rows = [
      row("open", { at: 50 }),
      row("answered-early", { status: INBOX_STATUS.ANSWERED, at: 10, settledAt: 20 }),
      row("closed-late", { status: INBOX_STATUS.CLOSED, at: 5, settledAt: 40 }),
      row("answered-unsettled", { status: INBOX_STATUS.ANSWERED, at: 30 }),
    ];

    expect(priorityHandled(rows).map((each) => each.title)).toEqual([
      "closed-late",
      "answered-unsettled",
      "answered-early",
    ]);
  });
});

describe("Re-prioritize", () => {
  it("adopts the newest ranking, drawing new asks in it", () => {
    const rows = [
      row("now-a", {
        priority: rank({ tier: INBOX_PRIORITY_TIER.LATER, position: 1, ranking: SECOND_RANKING }),
      }),
      row("arrived", {
        priority: rank({ tier: INBOX_PRIORITY_TIER.NOW, position: 0, ranking: SECOND_RANKING }),
      }),
    ];

    const state = priorityReprioritized(rows, NOW);
    const laid = priorityLaid(state, rows, NOW);

    expect(state.asking).toBeUndefined();
    expect(laid.ranking).toBe(false);
    expect(laid.banner).toBeUndefined();
    expect(drawn(laid).map((each) => [each.group, each.cards[0]?.titles])).toEqual([
      [PRIORITY_GROUP.NOW, ["arrived"]],
      [PRIORITY_GROUP.LATER, ["now-a"]],
    ]);
  });

  it("asks Chief of Staff to rank unranked asks and shows Ranking until the new ranking lands, then adopts it", () => {
    const waiting = [...ranked, row("unranked")];
    const asked = priorityReprioritized(waiting, NOW);

    expect(asked.asking).toBeDefined();
    expect(priorityLaid(asked, waiting, NOW).ranking).toBe(true);
    expect(priorityAwaited(asked, waiting, NOW + 1_000)).toBe(asked);

    const landed = [
      ...ranked.map((each) =>
        each.priority === undefined
          ? each
          : row(each.title, { priority: { ...each.priority, rankingId: SECOND_RANKING } }),
      ),
      row("unranked", {
        priority: rank({ tier: INBOX_PRIORITY_TIER.NOW, position: 9, ranking: SECOND_RANKING }),
      }),
    ];

    const adopted = priorityAwaited(asked, landed, NOW + 2_000);
    const laid = priorityLaid(adopted, landed, NOW + 2_000);

    expect(laid.ranking).toBe(false);
    expect(laid.banner).toBeUndefined();
    expect(laid.sections.map((each) => each.group)).not.toContain(PRIORITY_GROUP.UNRANKED);
  });

  it("leaves unranked asks under Not ranked yet when Chief of Staff doesn't rank in time", () => {
    const waiting = [...ranked, row("unranked")];
    const asked = priorityReprioritized(waiting, NOW);
    const late = priorityAwaited(asked, waiting, NOW + PRIORITY_RANK_WAIT_MS);
    const laid = priorityLaid(late, waiting, NOW + PRIORITY_RANK_WAIT_MS);

    expect(laid.ranking).toBe(false);
    expect(laid.sections.map((each) => each.group)).toContain(PRIORITY_GROUP.UNRANKED);
  });
});

describe("bundles", () => {
  const bundled = (tag: string, options: readonly string[]) =>
    row(tag, {
      options,
      priority: rank({
        tier: INBOX_PRIORITY_TIER.NEXT,
        position: Number(tag.at(-1)),
        bundle: "merges",
      }),
    });

  it("draws items sharing a bundle as one card, offering Do all when every open ask has the same options", () => {
    const rows = [
      bundled("pr-1", ["Merge", "Wait"]),
      row("solo", { priority: rank({ tier: INBOX_PRIORITY_TIER.NEXT, position: 2 }) }),
      bundled("pr-3", ["Merge", "Wait"]),
    ];

    const [section] = priorityLaid(priorityOpened(rows, NOW), rows, NOW).sections;

    expect(
      section?.cards.map((card) => ({
        titles: card.rows.map((each) => each.title),
        doAll: card.doAll,
      })),
    ).toEqual([
      { titles: ["pr-1", "pr-3"], doAll: ["Merge", "Wait"] },
      { titles: ["solo"], doAll: undefined },
    ]);
  });

  it("keeps a bundle together where it stood, answered asks in place, until every ask settles", () => {
    const rows = [
      bundled("pr-1", ["Merge", "Wait"]),
      row("solo", { priority: rank({ tier: INBOX_PRIORITY_TIER.NEXT, position: 2 }) }),
      bundled("pr-3", ["Merge", "Wait"]),
      bundled("pr-4", ["Merge", "Wait"]),
    ];

    const answered = (titles: readonly string[]) =>
      rows.map((each) =>
        titles.includes(each.title) ? { ...each, status: INBOX_STATUS.ANSWERED } : each,
      );

    const cards = (live: readonly InboxRow[]) =>
      priorityLaid(priorityOpened(rows, NOW), live, NOW).sections.flatMap((section) =>
        section.cards.map((card) => ({
          titles: card.rows.map((each) => each.title),
          handled: card.handled,
          reason: card.priority?.reason,
          doAll: card.doAll,
        })),
      );

    const solo = { titles: ["solo"], handled: false, reason: "Reason 2", doAll: undefined };

    expect(cards(answered(["pr-1", "pr-4"]))).toEqual([
      {
        titles: ["pr-1", "pr-3", "pr-4"],
        handled: false,
        reason: "Reason 3",
        doAll: ["Merge", "Wait"],
      },
      solo,
    ]);

    expect(cards(answered(["pr-1", "pr-3", "pr-4"]))).toEqual([
      { titles: ["pr-1", "pr-3", "pr-4"], handled: true, reason: undefined, doAll: undefined },
      solo,
    ]);
  });

  it("offers no Do all when the bundled asks' options differ", () => {
    const rows = [bundled("pr-1", ["Merge", "Wait"]), bundled("pr-2", ["Approve", "Decline"])];
    const [section] = priorityLaid(priorityOpened(rows, NOW), rows, NOW).sections;

    expect(section?.cards.map((card) => card.doAll)).toEqual([undefined]);
  });
});

describe("the Recent order", () => {
  it("lists the same asks newest first with no tiers, new asks included, a handled one kept in place as a stub", () => {
    const state = priorityOpened(
      ranked.map((each, at) => row(each.title, { at: 10 + at })),
      NOW,
    );

    const live = [
      ...ranked.map((each, at) =>
        each.title === "now-a"
          ? row("now-a", { status: INBOX_STATUS.CLOSED, at: 10 + at })
          : row(each.title, { at: 10 + at }),
      ),
      row("arrived", { at: 99 }),
    ];

    const recent = priorityRecent(state, live, NOW);

    expect(recent.map((each) => ({ title: each.row.title, handled: each.handled }))).toEqual([
      { title: "arrived", handled: false },
      { title: "now-a", handled: true },
      { title: "now-b", handled: false },
      { title: "next-a", handled: false },
      { title: "later-a", handled: false },
    ]);
  });
});

describe("the Recent order's handled stubs", () => {
  it("keep an ask that arrived after Priority opened, and a follow-up's time, once answered", () => {
    const opened = [row("older", { at: 10 }), row("followed", { at: 20 })];

    const live = [
      row("older", { at: 10 }),
      row("followed", { at: 60, askId: uuid("follow-up") }),
      row("arrived", { at: 40 }),
    ];

    const state = priorityNoted(priorityOpened(opened, NOW), live, NOW);

    const settled = [
      row("older", { at: 10 }),
      row("followed", { at: 60, askId: uuid("follow-up"), status: INBOX_STATUS.ANSWERED }),
      row("arrived", { at: 40, status: INBOX_STATUS.ANSWERED }),
    ];

    expect(
      priorityRecent(state, settled, NOW).map((each) => ({
        title: each.row.title,
        handled: each.handled,
      })),
    ).toEqual([
      { title: "followed", handled: true },
      { title: "arrived", handled: true },
      { title: "older", handled: false },
    ]);
  });
});

describe("an item's priority on the wire", () => {
  const read = Schema.decodeUnknownSync(inboxItemSchema);

  const wireItem = (priority: Readonly<Record<string, string | number>>) => ({
    id: uuid("wire"),
    agentId: AGENT,
    key: "wire",
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Wire",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    postedAt: 1,
    updatedAt: 1,
    priority,
  });

  it("reads a tier added later as Later", () => {
    expect(
      read(wireItem({ ...rank({ tier: INBOX_PRIORITY_TIER.NOW, position: 0 }), tier: "urgent" }))
        .priority?.tier,
    ).toBe(INBOX_PRIORITY_TIER.LATER);
  });

  it("reads the item without a priority it cannot read", () => {
    expect(read(wireItem({ tier: INBOX_PRIORITY_TIER.NOW })).priority).toBeUndefined();
  });
});
