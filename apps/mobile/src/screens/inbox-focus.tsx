import {
  CATCH_UP_WORDS,
  type CatchUpTally,
  catchUpNewFrom,
  catchUpTally,
} from "@repo/features/catch-up-model";
import { ASK_PRESS, RESOLVE } from "@repo/features/inbox-ask-words";
import {
  DECK_DONE,
  DECK_START,
  type DeckCard,
  type DeckPlace,
  deckCards,
  deckDone,
  deckHandled,
  deckPlaceHolding,
  deckStep,
  deckUnhandled,
  deckView,
  EMPTY_INBOX_DECK,
  type InboxDeck,
} from "@repo/features/inbox-deck-model";
import { type InboxRow, inboxRowOf } from "@repo/features/inbox-digest";
import {
  FEED_ENTRY,
  FEED_NEED_WORDS,
  type FeedManagerThread,
  type FeedTaskThread,
  feedEntryMark,
  feedEntryTitle,
} from "@repo/features/inbox-feed-model";
import {
  holderName,
  holderRepository,
  INBOX_FEED_EMPTY,
  INBOX_READ_MARK,
  type InboxAnyHolder,
  isUnread,
  knownAsk,
} from "@repo/features/inbox-list-model";
import { INBOX_ASK, INBOX_REPLY, openAskOf } from "@repo/features/inbox-wire";
import { iosAppRouteOf } from "@repo/features/ios-app-links";
import { IOS_PLACE_WORDS } from "@repo/features/ios-place-words";
import { LATER_SUBJECT, type LaterSubject } from "@repo/features/later-wire";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { cardThreadOf } from "@repo/features/manager-chat-thread-read";
import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import type { ManagerThreadMessage } from "@repo/features/manager-threads-live";
import { READ_MARK } from "@repo/features/read-mark";
import {
  selectInboxReader,
  selectManagerChat,
  selectManagerChatThread,
} from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  BAR_PRESS_LOOK,
  type BarFootItem,
  type BarMenu,
  BUZZ,
  barPress,
  buzz,
  CatchUpCard,
  CatchUpDeck,
  CatchUpEnd,
  CatchUpFace,
  CatchUpSlot,
  chatCardPictures,
  EmptyState,
  FeedCardHead,
  GLYPH,
  type LongPressGroup,
  ROW_ACTION_TONE,
  Screen,
  StackSubtitle,
  SWIPE_SIDE,
  SwipeCard,
  type SwipeCardHandle,
  type SwipeSide,
  type ThreadMessage,
  useColors,
  useMinute,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useTitleLinkNames } from "../inbox/preview-link-names.js";
import { type InboxThreadHeld, useInboxActs, useInboxThread } from "../inbox/use-inbox.js";
import { useInboxFeed } from "../inbox/use-inbox-feed.js";
import { useThreadAnswer, useThreadDraft } from "../inbox/use-thread-answer.js";
import { useKeeping } from "../keeping.js";
import type { Later } from "../later/use-later.js";
import { type PictureOf, useMemberPictures } from "../member-pictures.js";
import { useOpenLink } from "../open-link.js";
import { useReplyDrawnCount } from "../reply-drawn.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { useShowSidebarAct } from "../split-columns.js";
import { SPLIT_TAB, STAYS_PAGE } from "../split-route.js";
import { StackColumnBar } from "../stack-column-bar.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentRow } from "../tasks/task-windows.js";
import { useBarRoom } from "../use-bar-room.js";
import { ThreadComposer } from "./inbox-ask.js";
import { holderMark, ManagerAskBox, rowAsk, UNNAMED_MANAGER, useMarkAgent } from "./inbox-feed.js";
import {
  InboxFeedBar,
  type InboxHeld,
  InboxHeldScreen,
  inboxNotRead,
  olderLine,
  useThreadDrawn,
} from "./inbox-screens.js";
import { ChatThreadBox } from "./manager-thread-screens.js";

type FocusCard = DeckCard<InboxAnyHolder, InboxRow>;

type FocusTaskCard = FeedTaskThread<InboxAnyHolder, InboxRow>;

type FocusManagerCard = FeedManagerThread<InboxAnyHolder, InboxRow>;

const FOCUS_WORDS = {
  TITLE: IOS_PLACE_WORDS.ACTIVITY,
  FOCUS: "Focus",
  READING: "Reading your Inbox",
  SKIP: CATCH_UP_WORDS.SKIP,
  SKIP_DETAIL: CATCH_UP_WORDS.SKIP_DETAIL,
  DONE: CATCH_UP_WORDS.DONE,
  CAUGHT_UP: CATCH_UP_WORDS.CAUGHT_UP,
  UNDO: CATCH_UP_WORDS.UNDO,
} as const;

const NO_TALLY: CatchUpTally = { done: 0, skipped: 0 };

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

function focusLater(
  card: FocusCard,
  later: Later,
  readerId: string | undefined,
  onLater: (subject: LaterSubject) => void,
): BarMenu {
  if (card.kind === FEED_ENTRY.TASK_THREAD) return later.threadMenu(card.item, onLater);
  const asked = card.asks.findLast(({ item }) => rowAsk(item, readerId) !== undefined);

  if (asked !== undefined) return later.threadMenu(asked.item, onLater);

  return later.subjectMenu({
    kind: LATER_SUBJECT.MESSAGE,
    agentId: card.thread.agentId,
    chatId: card.thread.rootId,
  });
}

function managerMessage(
  message: ManagerThreadMessage,
  manager: ThreadMessage["writer"],
  pictureOf: PictureOf,
): ThreadMessage {
  const agent = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;
  const userId = message.authorUserId ?? undefined;

  return {
    id: message.id,
    writer: agent
      ? manager
      : { name: message.authorName, agent: false, id: userId, picture: pictureOf(userId) },
    at: message.createdAt,
    words: chatCardPictures(message).words,
    typed: !agent,
    media: [],
    edited: message.editedAt !== null,
  };
}

function focusHeadFacts(card: FocusCard, readerId: string | undefined) {
  const mark = feedEntryMark(card, readerId, Date.now());

  return {
    unread: card.unread,
    need: card.need === undefined ? undefined : FEED_NEED_WORDS[card.need],
    standing: mark === undefined ? undefined : { status: mark.status, label: mark.label },
  };
}

interface CardDoors {
  readonly keep: (key: string, card: SwipeCardHandle | undefined) => void;
  readonly committed: (card: FocusCard, side: SwipeSide) => void;
  readonly gone: (key: string) => void;
  readonly later: (key: string, subject: LaterSubject) => void;
}

function FocusThreadCard({
  card,
  listed,
  readerId,
  doors,
}: {
  readonly card: FocusTaskCard;
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
  readonly doors: CardDoors;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const acts = useInboxActs();
  const keeping = useKeeping();
  const answer = useThreadAnswer({ ...listed, glance: true }, readerId);
  const { draft } = useThreadDraft(answer);
  const handle = useRef<SwipeCardHandle>(null);
  const { keep } = doors;
  const { key } = card;

  const openThread = () =>
    router.push({
      pathname: onOwnTab(`/inbox/${encodeURIComponent(listed.item.id)}`),
      params: { [STAYS_PAGE.PARAM]: STAYS_PAGE.PAGE },
    });

  const openAsk = openAskOf(listed.item.thread ?? [])?.ask;
  const doing = openAsk !== undefined && knownAsk(openAsk) && openAsk.type === INBOX_ASK.DO;
  const notDone = () => answer.send({ ...draft, press: INBOX_REPLY.NOT_DONE });

  const messageMenu: readonly LongPressGroup[] = [
    [
      {
        label: CHAT_THREAD_WORDS.REPLY,
        symbol: GLYPH.REPLY_IN_THREAD,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: openThread,
      },
      ...(doing
        ? [
            {
              label: ASK_PRESS.NOT_DONE,
              symbol: GLYPH.UNDO,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: notDone,
            },
          ]
        : []),
    ],
  ];

  const thread = useThreadDrawn(listed, readerId, answer, undefined, {
    messageMenu,
    onLater: (subject) => doors.later(key, subject),
  });

  useReplyDrawnCount(listed.item.thread);

  useEffect(() => {
    keep(key, handle.current ?? undefined);

    return () => keep(key, undefined);
  }, [key, keep]);

  const { item, task, holder } = thread;
  const unread = isUnread(item);

  const headMenu: BarMenu = {
    label: holderName(holder),
    symbol: GLYPH.MORE,
    choices: [],
    actions: [],
    groups: [
      {
        items: [
          { label: CATCH_UP_WORDS.OPEN_THREAD, symbol: GLYPH.THREAD, onPress: openThread },
          {
            label: APP_SHORTCUTS[APP_COMMAND.COPY_LINK].label,
            symbol: GLYPH.LINK,
            onPress: () =>
              keeping.copyWords(
                linkOf(
                  { kind: LINK_DESTINATION.INBOX_ITEM, taskId: task?.id, itemId: item.id },
                  thread.workspaceStep,
                ),
              ),
          },
        ],
      },
      {
        items: [
          {
            label: unread ? INBOX_READ_MARK.READ : INBOX_READ_MARK.UNREAD,
            symbol: unread ? GLYPH.MARK_READ : GLYPH.MARK_UNREAD,
            onPress: () => acts.mark(inboxRowOf(item), !unread),
          },
          thread.laterMenu,
          ...(doing ? [{ label: ASK_PRESS.NOT_DONE, symbol: GLYPH.UNDO, onPress: notDone }] : []),
        ],
      },
    ],
  };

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
            head={
              <FeedCardHead
                place={holderName(holder)}
                mark={holderMark(holder)}
                title={thread.title}
                menu={headMenu}
                {...focusHeadFacts(card, readerId)}
              />
            }
            messages={thread.messages}
            replies={
              thread.replies === undefined ? undefined : { ...thread.replies, onPress: openThread }
            }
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

function FocusTaskDeckCard({
  card,
  doors,
}: {
  readonly card: FocusTaskCard;
  readonly doors: CardDoors;
}) {
  const { listed, readerId } = useInboxThread(card.item.id);

  if (listed === undefined) return null;

  return <FocusThreadCard card={card} listed={listed} readerId={readerId} doors={doors} />;
}

function FocusManagerDeckCard({
  card,
  doors,
}: {
  readonly card: FocusManagerCard;
  readonly doors: CardDoors;
}) {
  const handle = useRef<SwipeCardHandle>(null);
  const { keep } = doors;
  const { key } = card;
  const { agentId, rootId } = card.thread;
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const pictureOf = useMemberPictures();
  const manager = useAgentRow(agentId);
  const openLink = useOpenLink(manager?.workspaceId);
  const chatSelect = useMemo(() => selectManagerChat(agentId), [agentId]);
  const chat = useQuery({ ...appStateQuery, select: chatSelect }).data?.rows;
  const threadSelect = useMemo(() => selectManagerChatThread(agentId, rootId), [agentId, rootId]);
  const threadRead = useQuery({ ...appStateQuery, select: threadSelect }).data?.rows;

  useEffect(() => {
    keep(key, handle.current ?? undefined);

    return () => keep(key, undefined);
  }, [key, keep]);

  const thread = useMemo(
    () => cardThreadOf(card.thread, chat?.messages, threadRead, readerId),
    [card.thread, chat?.messages, threadRead, readerId],
  );

  const name = thread.managerTitle ?? UNNAMED_MANAGER;
  const links = useTitleLinkNames(card.asks[0]?.item.title ?? "");

  const writer = useMemo(
    () => ({
      name,
      agent: true,
      manager:
        thread.managerFace === null ? undefined : { face: thread.managerFace, working: false },
    }),
    [name, thread.managerFace],
  );

  const messages = useMemo(
    () =>
      [thread.root, ...thread.replies].map((message) => managerMessage(message, writer, pictureOf)),
    [thread.root, thread.replies, writer, pictureOf],
  );

  const asked = card.asks.findLast(({ item }) => rowAsk(item, readerId) !== undefined);

  const foot =
    asked === undefined ? (
      <ChatThreadBox key={rootId} agentId={agentId} root={rootId} />
    ) : (
      <ManagerAskBox
        key={asked.item.id}
        agentId={agentId}
        root={rootId}
        itemId={asked.item.id}
        agentName={name}
        press={null}
      />
    );

  return (
    <SwipeCard
      ref={handle}
      label={name}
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
          head={
            <FeedCardHead
              place={name}
              mark={{ face: thread.managerFace ?? undefined }}
              title={feedEntryTitle(card, links)}
              {...focusHeadFacts(card, readerId)}
            />
          }
          messages={messages}
          foot={foot}
          repository={manager?.repository ?? null}
          onOpenLink={openLink}
        />
      </CatchUpFace>
    </SwipeCard>
  );
}

function FocusDeckCard({ card, doors }: { readonly card: FocusCard; readonly doors: CardDoors }) {
  if (card.kind === FEED_ENTRY.TASK_THREAD) return <FocusTaskDeckCard card={card} doors={doors} />;

  return <FocusManagerDeckCard card={card} doors={doors} />;
}

function FocusBar({
  menu,
  subject,
  subtitle,
  pushed,
}: {
  readonly menu: BarMenu | undefined;
  readonly subject: readonly BarFootItem[];
  readonly subtitle: string | undefined;
  readonly pushed: boolean;
}) {
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const showSidebar = useShowSidebarAct();

  return (
    <>
      {regular ? (
        <StackColumnBar
          bar={{
            title: pushed ? FOCUS_WORDS.FOCUS : FOCUS_WORDS.TITLE,
            lead: showSidebar === undefined ? [] : [showSidebar],
            menu,
            acts: subject,
          }}
        />
      ) : (
        <InboxFeedBar
          menu={menu}
          subject={subject}
          pushed={pushed ? FOCUS_WORDS.FOCUS : undefined}
        />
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

interface FocusUndo {
  readonly key: string;
  readonly later: LaterSubject | undefined;
}

interface FocusOpened {
  readonly start: string | undefined;
  readonly leave: () => void;
  readonly settled: (itemId: string) => void;
}

export function InboxFocus({
  held,
  menu,
  opened,
}: {
  readonly held: InboxHeld;
  readonly menu: BarMenu | undefined;
  readonly opened?: FocusOpened | undefined;
}) {
  const shown = useInboxFeed(held.agent);
  const acts = useInboxActs();
  const markAgent = useMarkAgent();
  const now = useMinute();
  const barRoom = useBarRoom();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const [deck, setDeck] = useState<InboxDeck>(EMPTY_INBOX_DECK);
  const [place, setPlace] = useState<DeckPlace>(DECK_START);
  const [leaving, setLeaving] = useState<string | undefined>(undefined);
  const [rounds, setRounds] = useState<ReadonlyMap<string, number>>(new Map());
  const [undo, setUndo] = useState<FocusUndo | undefined>(undefined);
  const [tally, setTally] = useState<CatchUpTally>(NO_TALLY);
  const [starting, setStarting] = useState(opened?.start);
  const [settled, setSettled] = useState<string | undefined>(undefined);
  const handles = useRef(new Map<string, SwipeCardHandle>());

  const landed =
    shown.standing !== HELD_STANDING.NEVER && shown.standing !== HELD_STANDING.NEVER_FAILED;

  const cards = useMemo(() => deckCards(shown.entries), [shown.entries]);
  const view = deckView(deck, landed ? cards : [], place, now);

  if (view.deck !== deck) setDeck(view.deck);

  if (landed && starting !== undefined) {
    const startPlace = deckPlaceHolding(view.remaining, starting);

    setStarting(undefined);

    if (startPlace === undefined) setSettled(starting);
    else setPlace(startPlace);
  }

  const settledOf = opened?.settled;

  useEffect(() => {
    if (settled !== undefined) settledOf?.(settled);
  }, [settled, settledOf]);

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
      buzz(BUZZ.MEDIUM);
      setPlace(deckStep(remaining, at, 1) ?? DECK_START);
      setUndo({ key: card.key, later: undefined });
      setTally((was) => ({ ...was, skipped: was.skipped + 1 }));

      return;
    }

    setUndo(undefined);
    setTally((was) => ({ ...was, done: was.done + 1 }));
    setDeck((was) => deckHandled(was, card));
    const done = deckDone(card);

    if (done.kind === DECK_DONE.READ && done.thread !== undefined) {
      markAgent({
        agentId: done.thread.agentId,
        readMark: READ_MARK.READ,
        thread: done.thread.rootId,
      });
    }

    const went =
      done.kind === DECK_DONE.RESOLVE ? acts.resolveMany(done.items) : acts.readEach(done.items);

    void went.then((landedWrite) => {
      if (landedWrite) return;
      setDeck((was) => deckUnhandled(was, card));
      setTally((was) => ({ ...was, done: Math.max(0, was.done - 1) }));
      setPlace({ key: card.key, index: 0 });
    });
  };

  const laterOf = useCallback((key: string, later: LaterSubject) => {
    buzz(BUZZ.MEDIUM);
    setUndo({ key, later });
  }, []);

  const doors: CardDoors = { keep, committed, gone, later: laterOf };

  const press = async (side: SwipeSide) => {
    if (current === undefined) return;
    const went = await handles.current.get(current.key)?.commit(side);

    if (went !== true) buzz(BUZZ.WARNING);
  };

  if (!landed) {
    return (
      <>
        <FocusBar menu={menu} subject={[]} subtitle={undefined} pushed={opened !== undefined} />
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
  const onSkip = () => void press(SWIPE_SIDE.LEFT);
  const onDone = () => void press(SWIPE_SIDE.RIGHT);
  const undoAt = remaining.findIndex((card) => card.key === undo?.key);

  const undoable =
    undo !== undefined &&
    (undo.later === undefined ? undoAt !== -1 && current?.key !== undo.key : undoAt === -1);

  const onUndo = () => {
    if (!undoable) return;
    buzz(BUZZ.LIGHT);
    setPlace({ key: undo.key, index: undo.later === undefined ? undoAt : at });
    setUndo(undefined);

    if (undo.later === undefined) {
      setTally((was) => ({ ...was, skipped: Math.max(0, was.skipped - 1) }));

      return;
    }

    held.later.remove(undo.later);
  };

  const subject: readonly BarFootItem[] = [
    ...(undoable ? [{ label: FOCUS_WORDS.UNDO, symbol: GLYPH.UNDO, onPress: onUndo }] : []),
    ...(front === undefined
      ? []
      : [focusLater(front, held.later, readerId, (later) => laterOf(front.key, later))]),
  ];

  const leaveActs =
    opened === undefined ? [] : [{ label: FOCUS_WORDS.DONE, onPress: opened.leave, primary: true }];

  const cardActs = APP_SIDEBAR
    ? []
    : [
        { label: FOCUS_WORDS.SKIP, onPress: onSkip },
        { label: FOCUS_WORDS.DONE, onPress: onDone, primary: true },
      ];

  const footActs = front === undefined ? leaveActs : cardActs;

  return (
    <>
      <FocusBar
        menu={menu}
        subject={subject}
        subtitle={current === undefined ? undefined : focusPlace(at, remaining.length)}
        pushed={opened !== undefined}
      />
      {front === undefined || !APP_SIDEBAR ? null : (
        <FocusToolbar onSkip={onSkip} onDone={onDone} />
      )}
      <CatchUpDeck
        barRoom={barRoom}
        acts={footActs}
        end={
          <CatchUpEnd
            title={FOCUS_WORDS.CAUGHT_UP}
            description={catchUpTally(tally) ?? INBOX_FEED_EMPTY.CAUGHT_UP_LINE}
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

function FocusOpenedScreen({
  held,
}: {
  readonly held: InboxHeld;
  readonly menu: BarMenu | undefined;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const { item } = useLocalSearchParams<{ item?: string }>();

  const opened = useMemo(
    (): FocusOpened => ({
      start: item,
      leave: () => {
        if (router.canGoBack()) router.back();
        router.navigate(APP_SIDEBAR ? SPLIT_TAB.TASKS : SPLIT_TAB.AGENTS);
      },
      settled: (itemId) =>
        router.replace(onOwnTab(iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId }))),
    }),
    [item, router, onOwnTab],
  );

  return <InboxFocus held={held} menu={undefined} opened={opened} />;
}

export function InboxFocusScreen() {
  return <InboxHeldScreen view={FocusOpenedScreen} />;
}
