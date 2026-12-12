import { CATCH_UP_WORDS, catchUpNewFrom } from "@repo/features/catch-up-model";
import { RESOLVE } from "@repo/features/inbox-ask-words";
import {
  DECK_DONE,
  DECK_START,
  type DeckCard,
  type DeckPlace,
  deckCards,
  deckDone,
  deckHandled,
  deckStep,
  deckUnhandled,
  deckView,
  EMPTY_INBOX_DECK,
  type InboxDeck,
} from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { FEED_ENTRY, type FeedTaskThread } from "@repo/features/inbox-feed-model";
import {
  holderName,
  holderRepository,
  INBOX_FEED_EMPTY,
  INBOX_READ_MARK,
  type InboxAnyHolder,
} from "@repo/features/inbox-list-model";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { HELD_STANDING } from "@repo/host/held-read";
import {
  BAR_PRESS_LOOK,
  type BarMenu,
  barPress,
  CatchUpCard,
  CatchUpDeck,
  CatchUpEnd,
  CatchUpFace,
  CatchUpSlot,
  EmptyState,
  GLYPH,
  Screen,
  StackSubtitle,
  SWIPE_SIDE,
  SwipeCard,
  type SwipeCardHandle,
  type SwipeSide,
  useColors,
  useMinute,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { Stack } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type InboxThreadHeld, useInboxActs, useInboxThread } from "../inbox/use-inbox.js";
import { useInboxFeed } from "../inbox/use-inbox-feed.js";
import { useThreadAnswer } from "../inbox/use-thread-answer.js";
import { useReplyDrawnCount } from "../reply-drawn.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { useShowSidebarAct } from "../split-columns.js";
import { StackColumnBar } from "../stack-column-bar.js";
import { useBarRoom } from "../use-bar-room.js";
import { ThreadComposer } from "./inbox-ask.js";
import {
  InboxFeedBar,
  type InboxHeld,
  inboxNotRead,
  olderLine,
  useThreadDrawn,
} from "./inbox-screens.js";

type FocusCard = FeedTaskThread<InboxAnyHolder, InboxRow>;

const FOCUS_WORDS = {
  TITLE: IOS_PLACE_WORDS.ACTIVITY,
  READING: "Reading your Inbox",
  SKIP: CATCH_UP_WORDS.SKIP,
  SKIP_DETAIL: CATCH_UP_WORDS.SKIP_DETAIL,
  DONE: CATCH_UP_WORDS.DONE,
  CAUGHT_UP: CATCH_UP_WORDS.CAUGHT_UP,
} as const;

const DONE_DETAIL = {
  [DECK_DONE.RESOLVE]: RESOLVE,
  [DECK_DONE.READ]: INBOX_READ_MARK.READ,
} as const;

const LEFT_FACE = {
  title: FOCUS_WORDS.SKIP,
  detail: FOCUS_WORDS.SKIP_DETAIL,
  glyph: GLYPH.SKIP,
} as const;

const CARD_STYLE = { flex: 1 } as const;

function focusPlace(at: number, whole: number): string {
  return `${at + 1} of ${whole}`;
}

function taskThreads(cards: readonly DeckCard<InboxAnyHolder, InboxRow>[]): readonly FocusCard[] {
  return cards.flatMap((card) => (card.kind === FEED_ENTRY.TASK_THREAD ? [card] : []));
}

interface CardDoors {
  readonly keep: (key: string, card: SwipeCardHandle | undefined) => void;
  readonly committed: (card: FocusCard, side: SwipeSide) => void;
  readonly gone: (key: string) => void;
}

function FocusThreadCard({
  card,
  listed,
  readerId,
  doors,
}: {
  readonly card: FocusCard;
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
  readonly doors: CardDoors;
}) {
  const answer = useThreadAnswer({ ...listed, glance: true }, readerId);
  const thread = useThreadDrawn(listed, readerId, answer);
  const handle = useRef<SwipeCardHandle>(null);
  const { keep } = doors;
  const { key } = card;

  useReplyDrawnCount(listed.item.thread);

  useEffect(() => {
    keep(key, handle.current ?? undefined);

    return () => keep(key, undefined);
  }, [key, keep]);

  const writer = (thread.messages.find((message) => message.writer.agent) ?? thread.messages[0])
    ?.writer;

  if (writer === undefined) return null;

  const { item, task, holder } = thread;
  const names = task === undefined ? [holderName(holder)] : [task.name, thread.agentName];

  const foot = thread.composes ? (
    <ThreadComposer
      item={item}
      answer={answer}
      agentName={thread.agentName}
      place={{
        workspaceId: thread.workspaceId,
        taskId: task?.id,
        repository: holderRepository(holder),
      }}
      doors={thread.askDoors}
      askInThread={thread.asking !== undefined}
      inCard
    />
  ) : undefined;

  return thread.withPictures(
    <>
      <SwipeCard
        ref={handle}
        label={thread.title}
        right={{
          title: FOCUS_WORDS.DONE,
          detail: DONE_DETAIL[deckDone(card).kind],
          glyph: GLYPH.CHECK,
        }}
        left={LEFT_FACE}
        onCommit={(side) => doors.committed(card, side)}
        onGone={() => doors.gone(key)}
        style={CARD_STYLE}
        testID="focus-card"
      >
        <CatchUpFace>
          <CatchUpCard
            pill={{ writer, names }}
            messages={thread.messages}
            newFrom={catchUpNewFrom(item, readerId)}
            older={olderLine(thread.older, thread.carried)}
            asking={thread.asking}
            foot={foot}
            {...thread.drawing}
          />
        </CatchUpFace>
      </SwipeCard>
      {thread.reacting.sheet}
    </>,
  );
}

function FocusDeckCard({ card, doors }: { readonly card: FocusCard; readonly doors: CardDoors }) {
  const { listed, readerId } = useInboxThread(card.item.id);

  if (listed === undefined) return null;

  return <FocusThreadCard card={card} listed={listed} readerId={readerId} doors={doors} />;
}

function FocusBar({
  menu,
  later,
  subtitle,
}: {
  readonly menu: BarMenu | undefined;
  readonly later: BarMenu | undefined;
  readonly subtitle: string | undefined;
}) {
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const showSidebar = useShowSidebarAct();

  return (
    <>
      {regular ? (
        <StackColumnBar
          bar={{
            title: FOCUS_WORDS.TITLE,
            lead: showSidebar === undefined ? [] : [showSidebar],
            menu,
            acts: later === undefined ? [] : [later],
          }}
        />
      ) : (
        <InboxFeedBar menu={menu} subjectMenu={later} />
      )}
      {subtitle === undefined ? null : <StackSubtitle words={subtitle} leading />}
    </>
  );
}

function FocusToolbar({
  onSkip,
  onDone,
}: {
  readonly onSkip: () => void;
  readonly onDone: () => void;
}) {
  const colors = useColors();

  return (
    <Stack.Toolbar placement="bottom">
      <Stack.Toolbar.Button accessibilityLabel={FOCUS_WORDS.SKIP} onPress={onSkip}>
        {FOCUS_WORDS.SKIP}
      </Stack.Toolbar.Button>
      <Stack.Toolbar.Spacer />
      <Stack.Toolbar.Button
        {...barPress(BAR_PRESS_LOOK.PROMINENT, colors)}
        accessibilityLabel={FOCUS_WORDS.DONE}
        onPress={onDone}
      >
        {FOCUS_WORDS.DONE}
      </Stack.Toolbar.Button>
    </Stack.Toolbar>
  );
}

function slotKeys(keys: readonly (string | undefined)[]): readonly string[] {
  const shown = keys.filter((key) => key !== undefined);

  return shown.filter((key, at) => shown.lastIndexOf(key) === at);
}

export function InboxFocus({
  held,
  menu,
}: {
  readonly held: InboxHeld;
  readonly menu: BarMenu | undefined;
}) {
  const shown = useInboxFeed(held.agent);
  const acts = useInboxActs();
  const now = useMinute();
  const barRoom = useBarRoom();
  const [deck, setDeck] = useState<InboxDeck>(EMPTY_INBOX_DECK);
  const [place, setPlace] = useState<DeckPlace>(DECK_START);
  const [leaving, setLeaving] = useState<string | undefined>(undefined);
  const [rounds, setRounds] = useState<ReadonlyMap<string, number>>(new Map());
  const handles = useRef(new Map<string, SwipeCardHandle>());

  const landed =
    shown.standing !== HELD_STANDING.NEVER && shown.standing !== HELD_STANDING.NEVER_FAILED;

  const cards = useMemo(() => taskThreads(deckCards(shown.entries)), [shown.entries]);
  const view = deckView(deck, landed ? cards : [], place, now);

  if (view.deck !== deck) setDeck(view.deck);

  const byKey = new Map(cards.map((card) => [card.key, card] as const));
  const { current, remaining, at } = view;
  const next = remaining.length > 1 ? remaining[(at + 1) % remaining.length]?.key : undefined;

  const keep = useCallback((key: string, card: SwipeCardHandle | undefined) => {
    if (card === undefined) handles.current.delete(key);
    else handles.current.set(key, card);
  }, []);

  const gone = useCallback((key: string) => {
    setLeaving((was) => (was === key ? undefined : was));
    setRounds((was) => new Map(was).set(key, (was.get(key) ?? 0) + 1));
  }, []);

  const committed = (card: FocusCard, side: SwipeSide) => {
    setLeaving(card.key);

    if (side === SWIPE_SIDE.LEFT) {
      setPlace(deckStep(remaining, at, 1) ?? DECK_START);

      return;
    }

    setDeck((was) => deckHandled(was, card));
    const done = deckDone(card);

    const went =
      done.kind === DECK_DONE.RESOLVE ? acts.resolveMany(done.items) : acts.readEach(done.items);

    void went.then((landedWrite) => {
      if (landedWrite) return;
      setDeck((was) => deckUnhandled(was, card));
      setPlace({ key: card.key, index: 0 });
    });
  };

  const doors: CardDoors = { keep, committed, gone };

  const press = (side: SwipeSide) => {
    if (current === undefined) return;

    void handles.current.get(current.key)?.commit(side);
  };

  if (!landed) {
    return (
      <>
        <FocusBar menu={menu} later={undefined} subtitle={undefined} />
        <Screen>
          {inboxNotRead(shown) ?? (
            <EmptyState title={FOCUS_WORDS.READING} symbol={GLYPH.ACTIVITY} loading />
          )}
        </Screen>
      </>
    );
  }

  const slots = slotKeys([next, current?.key, leaving]);
  const front = current === undefined ? undefined : byKey.get(current.key);
  const onSkip = () => press(SWIPE_SIDE.LEFT);
  const onDone = () => press(SWIPE_SIDE.RIGHT);

  const footActs =
    front === undefined || APP_SIDEBAR
      ? []
      : [
          { label: FOCUS_WORDS.SKIP, onPress: onSkip },
          { label: FOCUS_WORDS.DONE, onPress: onDone, primary: true },
        ];

  return (
    <>
      <FocusBar
        menu={menu}
        later={front === undefined ? undefined : held.later.threadMenu(front.item)}
        subtitle={current === undefined ? undefined : focusPlace(at, remaining.length)}
      />
      {front === undefined || !APP_SIDEBAR ? null : (
        <FocusToolbar onSkip={onSkip} onDone={onDone} />
      )}
      <CatchUpDeck
        barRoom={barRoom}
        underBars
        acts={footActs}
        end={
          <CatchUpEnd
            title={FOCUS_WORDS.CAUGHT_UP}
            description={INBOX_FEED_EMPTY.CAUGHT_UP_LINE}
            symbol={GLYPH.CHECK}
            shown={current === undefined}
          />
        }
        testID="focus-deck"
      >
        {slots.map((key) => {
          const card = byKey.get(key);

          return (
            <CatchUpSlot key={key} front={key === current?.key && key !== leaving}>
              {card === undefined ? null : (
                <FocusDeckCard key={rounds.get(key) ?? 0} card={card} doors={doors} />
              )}
            </CatchUpSlot>
          );
        })}
      </CatchUpDeck>
    </>
  );
}
