import {
  DECK_START,
  type DeckCard,
  type DeckPlace,
  type DeckTrail,
  deckCards,
  deckPassAgain,
  deckSkipped,
  deckTrailBack,
  deckTrailCard,
  deckTrailed,
  deckTrailForward,
  deckTrailStart,
  deckView,
  EMPTY_INBOX_DECK,
  type InboxDeck,
} from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { inboxFeedEntries } from "@repo/features/inbox-feed-model";
import type { InboxAnyHolder, InboxGroup } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  CARD_FLING,
  CardStack,
  type CardStackAct,
  type CardStackPlace,
  EmptyState,
  useMinute,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import { Fragment, type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import { type DeckSent, DeckSentContext } from "./deck-sent.js";
import { OptionKeysContext } from "./inbox-ask-controls.js";
import { useInboxResolver } from "./inbox-close.js";
import { deckCardLater, finishDeckCard, laterDeckCard, sendDeckCard } from "./inbox-deck-done.js";
import {
  type CardDoors,
  focusReplyIn,
  InboxFocusCard,
  toggleEntryRead,
  useFeedActs,
  useReadWhileShown,
  type ViewedThread,
  wordsSelected,
} from "./inbox-feed.js";
import { FocusCaughtUp } from "./inbox-focus-caught-up.js";
import { useFocusSteps } from "./inbox-focus-steps.js";
import { cardsHeld, INBOX_ZERO_VIEW, InboxZero } from "./inbox-zero.js";
import { KeysSheet, type SheetGroup } from "./keys-sheet.js";
import { useItemLaters, useMessageLaters } from "./message-later.js";
import type { AgentsControl } from "./use-agents.js";
import { useFeedThreads } from "./use-feed-threads.js";
import type { InboxReadMarks } from "./use-inbox-read-marks.js";
import type { TasksControl } from "./use-tasks-tab.js";

const FOCUS_WORDS = {
  STACK: "Inbox cards",
  PREVIOUS: "Previous card",
  NEXT: "Skip to the next card",
  DONE: "Done",
  SKIP: "Skip",
  FAILED_TITLE: "Couldn't load your Inbox",
  RETRY: "Try again",
  KEYS_GROUP: "Focus",
  KEY_SKIP: "Skip to the next card",
  KEY_PREVIOUS: "Previous card",
  KEY_DONE: "Done and go to the next card",
  KEY_REPLY: "Reply in the card",
  KEY_SHOW: "Show shortcuts",
} as const;

const FOCUS_KEYS: readonly SheetGroup[] = [
  {
    title: FOCUS_WORDS.KEYS_GROUP,
    keys: [
      { label: FOCUS_WORDS.KEY_SKIP, chord: APP_SHORTCUTS[APP_COMMAND.NEXT_INBOX_ITEM].chord },
      {
        label: FOCUS_WORDS.KEY_PREVIOUS,
        chord: APP_SHORTCUTS[APP_COMMAND.PREVIOUS_INBOX_ITEM].chord,
      },
      { label: FOCUS_WORDS.KEY_DONE, chord: APP_SHORTCUTS[APP_COMMAND.RESOLVE].chord },
      {
        label: APP_SHORTCUTS[APP_COMMAND.TOGGLE_READ].label,
        chord: APP_SHORTCUTS[APP_COMMAND.TOGGLE_READ].chord,
      },
      {
        label: APP_SHORTCUTS[APP_COMMAND.REMIND_ME].label,
        chord: APP_SHORTCUTS[APP_COMMAND.REMIND_ME].chord,
      },
      { label: FOCUS_WORDS.KEY_REPLY, chord: APP_SHORTCUTS[APP_COMMAND.REPLY_TO_SELECTION].chord },
      { label: FOCUS_WORDS.KEY_SHOW, chord: APP_SHORTCUTS[APP_COMMAND.INBOX_SHORTCUTS].chord },
    ],
  },
];

const NO_FAILED_AGENTS: readonly never[] = [];

type FocusCard = DeckCard<InboxAnyHolder, InboxRow>;

function recentFirst(cards: readonly FocusCard[]): readonly FocusCard[] {
  return cards.toSorted((one, other) => other.activityAt - one.activityAt);
}

function deckPlace(count: number, at: number): CardStackPlace | undefined {
  return at < 0 || at >= count ? undefined : { at: at + 1, total: count };
}

function stackShown(frame: HTMLElement | null): boolean {
  return frame !== null && frame.closest("[hidden]") === null;
}

function stackHolds(frame: HTMLElement | null): boolean {
  if (frame === null || frame.closest("[hidden]") !== null) return false;
  const focused = document.activeElement;

  return focused === null || focused === document.body || frame.contains(focused);
}

interface FocusProps {
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly whole: ReadonlyMap<string, InboxItem>;
  readonly tasks: TasksControl;
  readonly agents: AgentsControl;
  readonly marks: InboxReadMarks;
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
  readonly shown: boolean;
  readonly head: ReactNode;
  readonly onViewThread?: ((viewed: ViewedThread) => void) | undefined;
  readonly onLeave: () => void;
  readonly toFeed: (() => void) | undefined;
  readonly managerId?: string | undefined;
}

export function InboxFocus(props: FocusProps): React.JSX.Element {
  return (
    <Fragment key={props.tasks.workspace?.id}>
      <FocusDeck {...props} />
    </Fragment>
  );
}

function FocusDeck({
  groups,
  whole,
  tasks,
  agents,
  marks,
  reading,
  failed,
  onRetry,
  shown,
  head,
  onViewThread,
  onLeave,
  toFeed,
  managerId,
}: FocusProps): React.JSX.Element {
  const frame = useRef<HTMLDivElement | null>(null);
  const readerId = tasks.me;
  const now = useMinute();
  const { threads, pending } = useFeedThreads(readerId, tasks.workspace?.id);
  const acts = useFeedActs(marks);
  const resolve = useInboxResolver();

  const doors: CardDoors = useMemo(
    () => ({ tasks, agents, acts, resolve, onViewThread }),
    [tasks, agents, acts, resolve, onViewThread],
  );

  const cards = useMemo(
    () =>
      recentFirst(
        deckCards(
          inboxFeedEntries({ groups, threads, agents: NO_FAILED_AGENTS, readerId, now, managerId }),
        ),
      ),
    [groups, threads, readerId, now, managerId],
  );

  const heldCards = cardsHeld(cards.length, tasks.workspace?.id, readerId);

  const [deck, setDeck] = useState<InboxDeck>(EMPTY_INBOX_DECK);
  const [place, setPlace] = useState<DeckPlace>(DECK_START);
  const [trail, setTrail] = useState<DeckTrail<InboxAnyHolder, InboxRow>>(deckTrailStart);
  const [letGo, setLetGo] = useState<string | undefined>(undefined);

  if (letGo !== undefined && place.key !== letGo) setLetGo(undefined);

  if (!tasks.shown && place.key !== undefined && letGo !== place.key) setLetGo(place.key);

  const holding = tasks.shown && place.key !== letGo ? place.key : undefined;
  const view = deckView(deck, cards, place, now, holding);

  if (view.deck !== deck) setDeck(view.deck);

  if (view.place !== place) setPlace(view.place);

  const { remaining, current, pass } = view;

  const trailed = deckTrailed(trail, current);

  if (trailed !== trail) setTrail(trailed);

  const liveKey = current?.key;
  const earlier = deckTrailCard(trailed, cards, liveKey);
  const backTo = deckTrailBack(trailed, liveKey);
  const forwardTo = deckTrailForward(trailed, liveKey);

  const skipPast = (card: FocusCard) => setDeck((held) => deckSkipped(held, card));

  const reviewSkipped = () => {
    setDeck(deckPassAgain(view));
    setPlace(DECK_START);
  };

  const done = (card: FocusCard) => {
    setLetGo(card.key);
    finishDeckCard(card, { resolve, marks, acts, onDeck: setDeck });
  };

  const holds = useCallback(() => stackHolds(frame.current), []);
  const acting = earlier ?? current;

  const sent: DeckSent | undefined =
    acting === undefined
      ? undefined
      : (answered) => {
          const settled = sendDeckCard(acting, { resolve, marks, acts, onDeck: setDeck }, answered);

          if (settled !== undefined) setLetGo(acting.key);

          return settled;
        };

  const unhandled = acting !== undefined && remaining.some((card) => card.key === acting.key);
  const [openEarlier, setOpenEarlier] = useState<string | undefined>(undefined);
  const earlierKey = earlier?.key;

  if (earlierKey !== undefined && unhandled && openEarlier !== earlierKey)
    setOpenEarlier(earlierKey);

  if (openEarlier !== undefined && openEarlier === earlierKey && !unhandled) {
    setOpenEarlier(undefined);

    if (forwardTo !== undefined) setTrail(forwardTo);
  }

  const keyed = (run: (() => void) | undefined) =>
    shown && run !== undefined ? () => (holds() ? run() : undefined) : undefined;

  const back =
    backTo === undefined
      ? undefined
      : () => {
          setLetGo(place.key);
          setTrail(backTo);
        };

  const forward =
    forwardTo !== undefined
      ? () => setTrail(forwardTo)
      : current !== undefined
        ? () => {
            setLetGo(current.key);
            skipPast(current);
          }
        : undefined;

  const finish = acting === undefined || !unhandled ? undefined : () => done(acting);

  const laterDoors = { itemLaters: useItemLaters(), messageLaters: useMessageLaters() };
  const actingLater = acting === undefined ? undefined : deckCardLater(acting, laterDoors);

  const putLater =
    acting === undefined || actingLater === undefined || !unhandled
      ? undefined
      : () => {
          setLetGo(acting.key);
          laterDeckCard(acting, actingLater, setDeck);
        };

  useReadWhileShown(acting, shown, acts);
  useFocusSteps({ back: shown ? back : undefined, forward: shown ? forward : undefined }, holds);
  useAppCommand(APP_COMMAND.RESOLVE, keyed(finish), holds);
  useAppCommand(APP_COMMAND.REMIND_ME, keyed(putLater), holds);
  useAppCommand(
    APP_COMMAND.TOGGLE_READ,
    keyed(acting === undefined ? undefined : () => toggleEntryRead(acting, acts)),
    holds,
  );
  useAppCommand(
    APP_COMMAND.REPLY_TO_SELECTION,
    keyed(acting === undefined ? undefined : () => focusReplyIn(frame.current)),
    () => holds() && !wordsSelected(),
  );
  const [sheet, setSheet] = useState(false);
  useAppCommand(
    APP_COMMAND.INBOX_SHORTCUTS,
    shown ? () => setSheet(stackShown(frame.current)) : undefined,
    FOCUSED_OFFER,
  );

  const keysSheet = (
    <KeysSheet
      open={sheet}
      groups={FOCUS_KEYS}
      closer={APP_SHORTCUTS[APP_COMMAND.INBOX_SHORTCUTS].chord}
      onDismiss={() => setSheet(false)}
    />
  );

  const caughtUp = pass.ended || (remaining.length === 0 && pass.done > 0);

  if (acting === undefined && caughtUp && !failed) {
    return (
      <div ref={frame} className="flex min-h-0 flex-1 flex-col">
        {head}
        {keysSheet}
        <ReplayUnmask>
          <FocusCaughtUp
            pass={pass}
            back={back}
            onReview={reviewSkipped}
            onDone={onLeave}
            holdsKeys={() => shown && holds()}
          />
        </ReplayUnmask>
      </div>
    );
  }

  if (acting === undefined) {
    return (
      <div ref={frame} className="flex min-h-0 flex-1 flex-col">
        {head}
        {keysSheet}
        {failed ? (
          <EmptyState
            icon={<GLYPH.FAILED />}
            title={FOCUS_WORDS.FAILED_TITLE}
            replayUnmasked
            alert
            action={{ label: FOCUS_WORDS.RETRY, icon: <GLYPH.RETRY />, onClick: onRetry }}
          />
        ) : null}
        {reading || pending || failed ? null : (
          <InboxZero view={INBOX_ZERO_VIEW.FOCUS} hadCards={heldCards} toFeed={toFeed} />
        )}
      </div>
    );
  }

  const shownAt = remaining.findIndex((card) => card.key === acting.key);

  const stackActs: readonly CardStackAct[] = [
    {
      label: FOCUS_WORDS.SKIP,
      icon: <GLYPH.CARRY_ON />,
      command: APP_COMMAND.NEXT_INBOX_ITEM,
      fling: CARD_FLING.BACK,
      onAct: () => forward?.(),
    },
    ...(finish === undefined
      ? []
      : [
          {
            label: FOCUS_WORDS.DONE,
            icon: <GLYPH.DONE />,
            command: APP_COMMAND.RESOLVE,
            primary: true,
            fling: CARD_FLING.ON,
            onAct: finish,
          },
        ]),
  ];

  return (
    <div ref={frame} className="flex min-h-0 flex-1 flex-col">
      {head}
      {keysSheet}
      <ReplayUnmask>
        <CardStack
          label={FOCUS_WORDS.STACK}
          cardKey={acting.key}
          place={deckPlace(remaining.length, shownAt)}
          previous={{ label: FOCUS_WORDS.PREVIOUS, onStep: back }}
          next={{ label: FOCUS_WORDS.NEXT, onStep: forward }}
          acts={stackActs}
          holdsKeys={() => shown && holds()}
        >
          <ReplayMask>
            <DeckSentContext value={sent}>
              <OptionKeysContext.Provider value={shown ? holds : undefined}>
                <InboxFocusCard card={acting} whole={whole} doors={doors} />
              </OptionKeysContext.Provider>
            </DeckSentContext>
          </ReplayMask>
        </CardStack>
      </ReplayUnmask>
    </div>
  );
}
