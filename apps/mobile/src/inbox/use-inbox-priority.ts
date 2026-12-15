import { messageFailureWords } from "@repo/features/agent-refusal-words";
import type { ListedAgent } from "@repo/features/agent-wire";
import type { InboxRow } from "@repo/features/inbox-digest";
import { feedEntryRead } from "@repo/features/inbox-feed-model";
import {
  PRIORITY_GROUP_WORDS,
  PRIORITY_LIST,
  PRIORITY_LIST_WORDS,
  PRIORITY_ORDER,
  PRIORITY_ORDER_WORDS,
  PRIORITY_WORDS,
  type PriorityLaid,
  type PriorityOrder,
  type PriorityRecentRow,
  type PriorityState,
  priorityAwaited,
  priorityBannerWords,
  priorityLaid,
  priorityNoted,
  priorityOpened,
  priorityRecent,
  priorityReprioritized,
} from "@repo/features/inbox-priority-model";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { ACT_KIND } from "@repo/host/acts";
import { standingHolds } from "@repo/host/held-read";
import {
  BUZZ,
  buzz,
  type FeedListSection,
  heldValue,
  type ListScopes,
  SCOPE_LOOK,
  useHeldValue,
  useMinute,
} from "@repo/ui-native";
import { useCallback, useMemo, useState } from "react";
import { useChiefOfStaff } from "../agents/use-managers.js";
import { useAwayFromFront } from "../away-from-front.js";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";
import type { InboxFeedShown, PhoneFeedEntry } from "./use-inbox-feed.js";

const PRIORITY_ORDER_HELD = heldValue<PriorityOrder>(PRIORITY_ORDER.PRIORITY);

const PRIORITY_SECTION = {
  RECENT: "priority-recent",
  HANDLED: "priority-handled",
} as const;

export interface PriorityMark {
  readonly reason: string | undefined;
}

export interface PriorityBannerShown {
  readonly words: string;
  readonly ranking: boolean;
  readonly rankedAt: number | undefined;
  readonly chief: ListedAgent | undefined;
}

export interface InboxPriorityShown {
  readonly sections: readonly FeedListSection<PhoneFeedEntry>[];
  readonly placed: ReadonlySet<string>;
  readonly marks: ReadonlyMap<string, PriorityMark>;
  readonly banner: PriorityBannerShown | undefined;
  readonly order: ListScopes;
  readonly reprioritize: () => void;
}

interface PriorityHeld {
  readonly state: PriorityState;
  readonly away: boolean;
}

type Fold = (key: string) => FeedListSection<PhoneFeedEntry>["fold"];

interface FeedRowsRead {
  readonly rows: readonly InboxRow[];
  readonly entryOf: ReadonlyMap<string, PhoneFeedEntry>;
}

function feedRows(entries: readonly PhoneFeedEntry[]): FeedRowsRead {
  const entryOf = new Map<string, PhoneFeedEntry>();
  const rows: InboxRow[] = [];

  for (const entry of entries) {
    for (const item of feedEntryRead(entry).items) {
      if (entryOf.has(item.id)) continue;
      entryOf.set(item.id, entry);
      rows.push(item);
    }
  }

  return { rows, entryOf };
}

interface EntriesPlacing {
  readonly placed: ReadonlySet<string>;
  readonly marks: ReadonlyMap<string, PriorityMark>;
  readonly take: (rows: readonly InboxRow[], mark?: PriorityMark) => readonly PhoneFeedEntry[];
}

function entriesPlacing(entryOf: ReadonlyMap<string, PhoneFeedEntry>): EntriesPlacing {
  const placed = new Set<string>();
  const marks = new Map<string, PriorityMark>();

  const take = (rows: readonly InboxRow[], mark?: PriorityMark) =>
    rows.flatMap((row) => {
      const entry = entryOf.get(row.id);

      if (entry === undefined || placed.has(entry.key)) return [];
      placed.add(entry.key);

      if (mark !== undefined) marks.set(entry.key, mark);

      return [entry];
    });

  return { placed, marks, take };
}

function rankedSections(
  laid: PriorityLaid<InboxRow>,
  placing: EntriesPlacing,
  foldOf: Fold,
): readonly FeedListSection<PhoneFeedEntry>[] {
  return laid.sections.flatMap((section) => {
    const entries = section.cards.flatMap((card) =>
      placing.take(card.rows.filter(asking), { reason: card.priority?.reason }),
    );

    if (entries.length === 0) return [];

    return [
      {
        key: section.group,
        title: PRIORITY_GROUP_WORDS[section.group],
        count: entries.length,
        entries,
        fold: foldOf(section.group),
      },
    ];
  });
}

function recentSections(
  rows: readonly InboxRow[],
  placing: EntriesPlacing,
  foldOf: Fold,
): readonly FeedListSection<PhoneFeedEntry>[] {
  const entries = placing.take(rows);

  if (entries.length === 0) return [];

  return [
    {
      key: PRIORITY_SECTION.RECENT,
      title: PRIORITY_WORDS.NEEDS_YOU,
      count: entries.length,
      entries,
      fold: foldOf(PRIORITY_SECTION.RECENT),
    },
  ];
}

function handledSection(
  rows: readonly InboxRow[],
  placing: EntriesPlacing,
  foldOf: Fold,
): readonly FeedListSection<PhoneFeedEntry>[] {
  const entries = placing.take(rows);

  if (entries.length === 0) return [];

  return [
    {
      key: PRIORITY_SECTION.HANDLED,
      title: PRIORITY_LIST_WORDS[PRIORITY_LIST.HANDLED],
      count: entries.length,
      entries,
      fold: foldOf(PRIORITY_SECTION.HANDLED),
    },
  ];
}

function asking(row: InboxRow): boolean {
  return row.status === INBOX_STATUS.OPEN;
}

function laidHandled(laid: PriorityLaid<InboxRow>): readonly InboxRow[] {
  return laid.sections.flatMap((section) =>
    section.cards.flatMap((card) => card.rows.filter((row) => !asking(row))),
  );
}

function recentAndHandled(
  recent: readonly PriorityRecentRow<InboxRow>[],
  placing: EntriesPlacing,
  foldOf: Fold,
): readonly FeedListSection<PhoneFeedEntry>[] {
  const open = recent.flatMap((each) => (each.handled ? [] : [each.row]));
  const handled = recent.flatMap((each) => (each.handled ? [each.row] : []));

  return [...recentSections(open, placing, foldOf), ...handledSection(handled, placing, foldOf)];
}

function orderScopes(chosen: PriorityOrder): ListScopes {
  return {
    label: PRIORITY_WORDS.ORDER,
    look: SCOPE_LOOK.MENU,
    scopes: Object.values(PRIORITY_ORDER).map((each) => ({
      label: PRIORITY_ORDER_WORDS[each],
      selected: each === chosen,
      onPress: () => PRIORITY_ORDER_HELD.set(each),
    })),
  };
}

type HeldSet = (change: (was: PriorityHeld | undefined) => PriorityHeld | undefined) => void;

function useRankNow(
  workspaceId: string | undefined,
  setHeld: HeldSet,
): (asked: PriorityHeld) => void {
  const acts = useHostActs();
  const write = useWrite();

  return useCallback(
    (asked: PriorityHeld) => {
      setHeld(() => asked);

      if (asked.state.asking === undefined || workspaceId === undefined) return;

      const stopAsking = () =>
        setHeld((was) =>
          was === undefined ? was : { ...was, state: { ...was.state, asking: undefined } },
        );

      let queued = true;

      void write(
        async () => {
          const answer = await acts[ACT_KIND.AGENTS_INBOX_RANK_NOW]({ workspaceId });

          if (!("failure" in answer)) queued = answer.queued;

          return answer;
        },
        {
          refused: (answer) =>
            "failure" in answer ? messageFailureWords(answer.failure) : undefined,
        },
      ).then((went) => {
        if (went && queued) return;
        stopAsking();

        if (went) buzz(BUZZ.SUCCESS);
      });
    },
    [acts, write, workspaceId, setHeld],
  );
}

export function useInboxPriority(shown: InboxFeedShown): InboxPriorityShown {
  const now = useMinute();
  const away = useAwayFromFront();
  const landed = shown.held > 0 || standingHolds(shown.inbox);
  const chosen = useHeldValue(PRIORITY_ORDER_HELD);
  const chief = useChiefOfStaff(shown.workspaceId).agent;
  const { rows, entryOf } = useMemo(() => feedRows(shown.entries), [shown.entries]);

  const [held, setHeld] = useState<PriorityHeld | undefined>(() =>
    landed ? { state: priorityOpened(rows, Date.now()), away } : undefined,
  );

  const [folded, setFolded] = useState<ReadonlySet<string>>(
    () => new Set([PRIORITY_SECTION.HANDLED]),
  );

  let standing = held;

  if (landed && (standing === undefined || (standing.away && !away))) {
    standing = { state: priorityOpened(rows, Date.now()), away };
    setHeld(standing);
  } else if (standing !== undefined) {
    const state = priorityAwaited(priorityNoted(standing.state, rows, now), rows, now);

    if (state !== standing.state || standing.away !== away) {
      standing = { state, away };
      setHeld(standing);
    }
  }

  const state = standing?.state;

  const rankNow = useRankNow(shown.workspaceId, setHeld);

  const reprioritize = useCallback(() => {
    rankNow({ state: priorityReprioritized(rows, Date.now()), away });
  }, [rankNow, rows, away]);

  return useMemo(() => {
    const foldOf: Fold = (key) => ({
      folded: folded.has(key),
      onFold: (shut: boolean) =>
        setFolded((was) => {
          const next = new Set(was);

          if (shut) next.add(key);
          else next.delete(key);

          return next;
        }),
    });

    const placing = entriesPlacing(entryOf);
    const order = orderScopes(chosen);

    if (state === undefined) {
      return {
        sections: [],
        placed: placing.placed,
        marks: placing.marks,
        banner: undefined,
        order,
        reprioritize,
      };
    }

    const laid = priorityLaid(state, rows, now);

    const sections =
      chosen === PRIORITY_ORDER.PRIORITY
        ? [
            ...rankedSections(laid, placing, foldOf),
            ...handledSection(laidHandled(laid), placing, foldOf),
          ]
        : recentAndHandled(priorityRecent(state, rows, now), placing, foldOf);

    const banner =
      laid.banner === undefined && !laid.ranking
        ? undefined
        : {
            words:
              laid.banner === undefined ? PRIORITY_WORDS.RANKING : priorityBannerWords(laid.banner),
            ranking: laid.ranking,
            rankedAt: state.snapshot.rankedAt,
            chief,
          };

    return { sections, placed: placing.placed, marks: placing.marks, banner, order, reprioritize };
  }, [state, rows, entryOf, now, chosen, folded, chief, reprioritize]);
}
