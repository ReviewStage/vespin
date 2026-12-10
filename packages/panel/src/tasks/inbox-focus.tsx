import type { InboxRow } from "@repo/features/inbox-digest";
import {
  type InboxAnyHolder,
  type InboxGroup,
  inboxItemPutOff,
  isUnread,
} from "@repo/features/inbox-list-model";
import { REMIND_TIMES } from "@repo/features/inbox-remind-times";
import type { InboxItem } from "@repo/features/inbox-wire";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  CARD_FLING,
  CardStack,
  type CardStackAct,
  EMPTY_STATE_ACTION_LOOK,
  EmptyState,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { type ReactNode, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { InboxFocusCard } from "./inbox-feed.js";
import { useItemLaters } from "./message-later.js";
import type { AgentsControl } from "./use-agents.js";
import type { InboxReadMarks } from "./use-inbox-read-marks.js";
import type { TasksControl } from "./use-tasks-tab.js";

const FOCUS_WORDS = {
  STACK: "Inbox cards",
  PREVIOUS: "Previous card",
  NEXT: "Skip to the next card",
  DONE: "Done",
  LATER: "Later",
  SKIP: "Skip",
  ZERO_TITLE: "Inbox zero",
  ZERO_BODY: "You went through every card. New asks land here as agents send them.",
  ZERO_BACK: "Back to the feed",
} as const;

const LATER_TIME = REMIND_TIMES[1];

interface FocusCard {
  readonly holder: InboxAnyHolder;
  readonly row: InboxRow;
}

interface FocusDeck {
  readonly order: readonly string[];
  readonly asksAt: ReadonlyMap<string, number>;
}

function openAsksOf(row: InboxRow): number {
  return row.digest.openAsks.length;
}

function actionable(row: InboxRow, now: number): boolean {
  if (inboxItemPutOff(row, now)) return false;

  return isUnread(row) || openAsksOf(row) > 0;
}

function listedCards(groups: readonly InboxGroup<InboxAnyHolder>[]): Map<string, FocusCard> {
  const cards = new Map<string, FocusCard>();

  for (const { holder, items } of groups) {
    for (const row of items) cards.set(row.id, { holder, row });
  }

  return cards;
}

function grownDeck(deck: FocusDeck, cards: ReadonlyMap<string, FocusCard>, now: number): FocusDeck {
  const held = new Set(deck.order);
  const fresh = [...cards.values()].filter(({ row }) => !held.has(row.id) && actionable(row, now));

  if (fresh.length === 0) return deck;
  const asksAt = new Map(deck.asksAt);

  for (const { row } of fresh) asksAt.set(row.id, openAsksOf(row));

  return { order: [...deck.order, ...fresh.map(({ row }) => row.id)], asksAt };
}

function answered(card: FocusCard, deck: FocusDeck): boolean {
  return (deck.asksAt.get(card.row.id) ?? 0) > 0 && openAsksOf(card.row) === 0;
}

function remainingCards(
  deck: FocusDeck,
  cards: ReadonlyMap<string, FocusCard>,
  handled: ReadonlySet<string>,
): readonly FocusCard[] {
  return deck.order.flatMap((id) => {
    const card = cards.get(id);

    return card === undefined || handled.has(id) || answered(card, deck) ? [] : [card];
  });
}

function stackHolds(frame: HTMLElement | null): boolean {
  if (frame === null || frame.closest("[hidden]") !== null) return false;
  const focused = document.activeElement;

  return focused === null || focused === document.body || frame.contains(focused);
}

const EMPTY_DECK: FocusDeck = { order: [], asksAt: new Map() };

export function InboxFocus({
  groups,
  whole,
  tasks,
  agents,
  marks,
  reading,
  shown,
  head,
  onLeave,
}: {
  groups: readonly InboxGroup<InboxAnyHolder>[];
  whole: ReadonlyMap<string, InboxItem>;
  tasks: TasksControl;
  agents: AgentsControl;
  marks: InboxReadMarks;
  reading: boolean;
  shown: boolean;
  head: ReactNode;
  onLeave: () => void;
}): React.JSX.Element {
  const frame = useRef<HTMLDivElement | null>(null);
  const laters = useItemLaters();
  const cards = listedCards(groups);
  const [deck, setDeck] = useState(EMPTY_DECK);
  const [handled, setHandled] = useState<ReadonlySet<string>>(() => new Set());
  const [index, setIndex] = useState(0);
  const grown = grownDeck(deck, cards, Date.now());

  if (grown !== deck) setDeck(grown);

  const remaining = remainingCards(grown, cards, handled);
  const at = Math.min(index, Math.max(0, remaining.length - 1));
  const current = remaining[at];
  const settled = grown.order.length - remaining.length;

  const handle = (card: FocusCard) => setHandled((was) => new Set(was).add(card.row.id));

  const done = (card: FocusCard) => {
    if (isUnread(card.row)) marks.onMarkEach([card.row]);
    handle(card);
  };

  const later = (card: FocusCard) => {
    laters(card.row)?.onLater(LATER_TIME?.at(Date.now()) ?? null);
    handle(card);
  };

  const step = (by: 1 | -1) => {
    if (remaining.length === 0) return;
    setIndex((at + by + remaining.length) % remaining.length);
  };

  const holds = () => stackHolds(frame.current);
  const live = shown && current !== undefined;

  const on = (run: (card: FocusCard) => void) =>
    live ? () => (holds() ? run(current) : undefined) : undefined;

  useAppCommand(APP_COMMAND.NEXT_INBOX_ITEM, live ? () => holds() && step(1) : undefined, holds);
  useAppCommand(
    APP_COMMAND.PREVIOUS_INBOX_ITEM,
    live ? () => holds() && step(-1) : undefined,
    holds,
  );
  useAppCommand(APP_COMMAND.RESOLVE, on(done), holds);
  useAppCommand(APP_COMMAND.REMIND_ME, on(later), holds);

  if (current === undefined) {
    return (
      <div ref={frame} className="flex min-h-0 flex-1 flex-col">
        {head}
        {reading ? null : (
          <EmptyState
            icon={<GLYPH.DONE />}
            title={FOCUS_WORDS.ZERO_TITLE}
            replayUnmasked
            action={{
              label: FOCUS_WORDS.ZERO_BACK,
              look: EMPTY_STATE_ACTION_LOOK.QUIET,
              icon: <GLYPH.INBOX />,
              onClick: onLeave,
            }}
          >
            {FOCUS_WORDS.ZERO_BODY}
          </EmptyState>
        )}
      </div>
    );
  }

  const acts: readonly CardStackAct[] = [
    {
      label: FOCUS_WORDS.SKIP,
      icon: <GLYPH.CARRY_ON />,
      command: APP_COMMAND.NEXT_INBOX_ITEM,
      fling: CARD_FLING.BACK,
      onAct: () => step(1),
    },
    {
      label: FOCUS_WORDS.LATER,
      icon: <GLYPH.TIME />,
      command: APP_COMMAND.REMIND_ME,
      onAct: () => later(current),
    },
    {
      label: FOCUS_WORDS.DONE,
      icon: <GLYPH.DONE />,
      command: APP_COMMAND.RESOLVE,
      primary: true,
      fling: CARD_FLING.ON,
      onAct: () => done(current),
    },
  ];

  return (
    <div ref={frame} className="flex min-h-0 flex-1 flex-col">
      {head}
      <CardStack
        label={FOCUS_WORDS.STACK}
        cardKey={current.row.id}
        place={{ at: at + 1, total: remaining.length, settled, whole: grown.order.length }}
        previous={{ label: FOCUS_WORDS.PREVIOUS, onStep: at > 0 ? () => step(-1) : undefined }}
        next={{
          label: FOCUS_WORDS.NEXT,
          onStep: remaining.length > 1 ? () => step(1) : undefined,
        }}
        acts={acts}
        flings={{
          [CARD_FLING.BACK]: { label: FOCUS_WORDS.SKIP, onFling: () => step(1) },
          [CARD_FLING.ON]: { label: FOCUS_WORDS.DONE, onFling: () => done(current) },
        }}
        holdsKeys={() => shown && holds()}
      >
        <InboxFocusCard
          holder={current.holder}
          row={current.row}
          whole={whole.get(current.row.id)}
          tasks={tasks}
          agents={agents}
          marks={marks}
        />
      </CardStack>
    </div>
  );
}
