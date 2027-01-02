import {
  CATCH_UP_LEFT,
  CATCH_UP_SEND,
  CATCH_UP_WORDS,
  type CatchUpLeft,
  type CatchUpRun,
  catchUpAsks,
  catchUpBack,
  catchUpDeck,
  catchUpDelivery,
  catchUpDraft,
  catchUpFold,
  catchUpLeave,
  catchUpLeftWords,
  catchUpOpenAsks,
  catchUpPressGate,
  catchUpRun,
  catchUpSend,
  catchUpSlots,
  catchUpTally,
  catchUpUndo,
} from "@repo/features/catch-up-model";
import { DRAFTS_AND_SENT_WORDS } from "@repo/features/drafts-sent-model";
import { inboxRowOf } from "@repo/features/inbox-digest";
import type { InboxDraft } from "@repo/features/inbox-draft";
import { agentFeedEntries, earlierMessagesWords } from "@repo/features/inbox-feed-model";
import {
  holderRepository,
  INBOX_EARLIER_WORDS,
  INBOX_NOT_READ,
  isUnread,
  knownAsk,
} from "@repo/features/inbox-list-model";
import { type InboxItem, openAskOf } from "@repo/features/inbox-wire";
import { IOS_CATCH_UP_ROUTE, iosAppRouteOf } from "@repo/features/ios-app-links";
import { type ChatAskPlace, inboxThreadHref } from "@repo/features/ios-chat-ask-route";
import type { LaterSubject } from "@repo/features/later-wire";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { readFailedWords } from "@repo/features/words";
import { selectAccountId } from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import {
  type BarMenu,
  BUTTON_LOOK,
  BUZZ,
  buzz,
  CatchUpCard,
  CatchUpDeck,
  CatchUpEnd,
  CatchUpFace,
  CatchUpSlot,
  EmptyState,
  FacesAtRest,
  type FeedCardEarlier,
  GLYPH,
  glyphSymbol,
  NativeAskNote,
  Screen,
  SWIPE_SIDE,
  SwipeCard,
  type SwipeCardHandle,
  type SwipeSide,
  swipeCardDragEnabled,
  useMinute,
} from "@repo/ui-native";

import { Predicate } from "effect";
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import {
  type ComponentProps,
  createContext,
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { DRAFTS_ROUTE } from "../drafts/drafts-routes.js";
import { useAppState } from "../host/use-app-state.js";
import { inboxItemMenu } from "../inbox/inbox-item-menu.js";
import { useChatEarlier } from "../inbox/use-chat-earlier.js";
import { useHeldRoute } from "../inbox/use-held-route.js";
import { type InboxThreadHeld, useInboxActs, useInboxThread } from "../inbox/use-inbox.js";
import { type InboxFeedRead, useInboxNeedsYou } from "../inbox/use-inbox-feed.js";
import { type ThreadAnswer, useThreadAnswer, useThreadDraft } from "../inbox/use-thread-answer.js";
import { useUnsentSends } from "../inbox/use-unsent-sends.js";
import { useKeeping } from "../keeping.js";
import { useLater } from "../later/use-later.js";
import { lowerKeyboard } from "../native-interactions-module.js";
import { movePushOpen } from "../push-open.js";
import { usePushStood } from "../push-stood.js";
import { useReplyDrawnCount } from "../reply-drawn.js";
import { usePushTargetReady } from "../screen-open.js";
import { appSidebarNow } from "../sidebar-shown.js";
import { SPLIT_TAB } from "../split-route.js";
import { stackBarMenu } from "../stack-bar-menu.js";
import { useOnOwnTab } from "../tab-route.js";
import { useBarRoom } from "../use-bar-room.js";
import { FeedNotRead } from "./feed-not-read.js";
import { type AskSeen, ThreadComposer } from "./inbox-ask.js";
import { olderLine, useChatAskPlace, useThreadDrawn } from "./inbox-screens.js";

interface CardDoor {
  readonly card: RefObject<SwipeCardHandle | null>;
  readonly refuse: () => void;
}

interface DeckDoors {
  readonly keep: (id: string, door: CardDoor | undefined) => void;
  readonly left: (id: string, left: CatchUpLeft, later?: LaterSubject) => void;
  readonly gone: (id: string) => void;
  readonly returning: (id: string, back: Promise<boolean | undefined> | undefined) => void;
}

type PlannedLeave =
  | { readonly left: typeof CATCH_UP_LEFT.LATER; readonly subject: LaterSubject }
  | {
      readonly left: typeof CATCH_UP_LEFT.SENT;
      readonly draft: InboxDraft;
      readonly resolve?: ((sent: boolean) => void) | undefined;
    };

const MORE = { label: "More", symbol: GLYPH.MORE } as const;

const CARD_STYLE = { flex: 1 } as const;

const BEHIND_FALLBACK_MS = 450;

const COMPOSER_TEST_IDS = {
  field: "catch-up-composer-field",
  add: "catch-up-composer-add",
  send: "catch-up-composer-send",
} as const;

const RIGHT_FACE_GLYPH = GLYPH.CHECK;

const DeckFront = createContext<string | undefined>(undefined);

const DeckFlying = createContext(false);

interface CardMenu {
  readonly id: string;
  readonly menu: BarMenu;
}

const DeckMenu = createContext<(shown: CardMenu) => void>(() => undefined);

function DeckBarMenu({ id, menu }: CardMenu) {
  const front = useContext(DeckFront) === id;
  const show = useContext(DeckMenu);

  useEffect(() => {
    if (front) show({ id, menu });
  }, [front, show, id, menu]);

  return null;
}

const LEFT_FACE = {
  title: CATCH_UP_WORDS.SKIP,
  detail: CATCH_UP_WORDS.SKIP_DETAIL,
  glyph: GLYPH.SKIP,
} as const;

function shownOf(seen: AskSeen | undefined, item: InboxItem, draft: InboxDraft): InboxDraft {
  const asking = openAskOf(item.thread ?? []);

  return seen === undefined || asking === undefined || !knownAsk(asking.ask)
    ? draft
    : seen(asking.ask, draft);
}

function DeckComposer({
  id,
  ...composer
}: Omit<ComponentProps<typeof ThreadComposer>, "testIds"> & { readonly id: string }) {
  const front = useContext(DeckFront) === id;

  return <ThreadComposer {...composer} testIds={front ? COMPOSER_TEST_IDS : undefined} />;
}

function DeckChatPlace({
  item,
  place,
}: {
  readonly item: InboxItem;
  readonly place: RefObject<ChatAskPlace | undefined>;
}) {
  const chat = useChatAskPlace(useContext(DeckFront) === item.id ? item : undefined);

  useEffect(() => {
    place.current = chat;
  }, [chat, place]);

  return null;
}

function DeckSwipeCard({ swipeEnabled, ...card }: ComponentProps<typeof SwipeCard>) {
  const flying = useContext(DeckFlying);

  return <SwipeCard {...card} swipeEnabled={swipeEnabled !== false && !flying} />;
}

function DeckThreadCard({
  listed,
  readerId,
  sentInRun,
  keyboardUp,
  doors,
}: {
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
  readonly sentInRun: boolean;
  readonly keyboardUp: boolean;
  readonly doors: DeckDoors;
}) {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const inboxActs = useInboxActs();
  const keeping = useKeeping();
  const stored = useThreadAnswer({ ...listed, glance: true }, readerId);
  const [own, setOwn] = useState(false);
  const [told, setTold] = useState(false);
  const [earlierOpen, setEarlierOpen] = useState(false);
  const [shownFrom, setShownFrom] = useState<string | undefined>(undefined);
  const [composerFocused, setComposerFocused] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [sentDraft, setSentDraft] = useState<InboxDraft | undefined>(undefined);
  const seen = own ? undefined : catchUpDraft;
  const card = useRef<SwipeCardHandle>(null);
  const refused = useRef(false);
  const leavingAs = useRef<PlannedLeave | undefined>(undefined);
  const draft = shownOf(seen, listed.item, useThreadDraft(stored).draft);

  useReplyDrawnCount(listed.item);

  const chatPlace = useRef<ChatAskPlace | undefined>(undefined);

  const openThread = () => {
    const { pathname, params } = inboxThreadHref(listed.item.id, chatPlace.current);

    router.push({ pathname: onOwnTab(pathname), params });
  };

  const leaveForLater = useCallback((subject: LaterSubject) => {
    leavingAs.current = { left: CATCH_UP_LEFT.LATER, subject };
    void card.current?.commit(SWIPE_SIDE.LEFT);
  }, []);

  const answer: ThreadAnswer = {
    ...stored,
    onDraft: (next) => {
      setOwn(true);
      setTold(false);
      stored.onDraft(Predicate.isFunction(next) ? (now) => next(shownOf(seen, item, now)) : next);
    },
  };

  const thread = useThreadDrawn(listed, readerId, answer, seen, {
    reply: openThread,
    markUnread: (messageId, sentAt) =>
      inboxActs.mark(inboxRowOf(listed.item), true, { messageId, sentAt }),
    onLater: leaveForLater,
  });

  const { item, task } = thread;
  const id = item.id;
  const messages = item.thread ?? [];
  const { keep } = doors;

  useEffect(() => {
    keep(id, {
      card,
      refuse: () => setTold(true),
    });

    return () => keep(id, undefined);
  }, [id, keep]);

  const sending = catchUpSend(messages, sentDraft ?? draft, sentInRun);
  const refusal = told && sending.kind === CATCH_UP_SEND.BLOCKED ? sending.words : undefined;

  const chat = useChatEarlier(item, thread.messages, readerId, thread.agentWriter, thread.askDoors);
  const fold = catchUpFold(item, readerId, shownFrom, chat?.thread);

  if (listed.reading !== true && fold.from !== shownFrom) setShownFrom(fold.from);

  const laid = chat?.messages ?? thread.messages;

  const hidden = earlierOpen
    ? 0
    : Math.max(
        0,
        laid.findIndex((each) => each.id === fold.from),
      );

  const shownMessages = laid.slice(hidden);
  const folded = hidden > 0;
  const missing = chat === undefined ? 0 : chat.thread.missing;

  const earlier: FeedCardEarlier | undefined = folded
    ? {
        count: hidden + (missing ?? 0),
        words:
          missing === undefined
            ? INBOX_EARLIER_WORDS.EARLIER_MESSAGES
            : earlierMessagesWords(hidden + missing),
        onOpen: () => setEarlierOpen(true),
      }
    : undefined;

  const chatRoot = chat === undefined ? undefined : laid[0]?.id;
  const older = chat?.older ?? olderLine(thread.older, thread.carried);

  if (thread.messages.length === 0) return null;

  const committed = (side: SwipeSide) => {
    const planned = leavingAs.current;
    leavingAs.current = undefined;

    if (planned !== undefined) {
      if (planned.left === CATCH_UP_LEFT.LATER) {
        buzz(BUZZ.MEDIUM);
        doors.left(id, CATCH_UP_LEFT.LATER, planned.subject);

        return;
      }

      if (answer.send(planned.draft)) {
        planned.resolve?.(true);
        doors.left(id, CATCH_UP_LEFT.SENT);

        return;
      }

      planned.resolve?.(false);
      refused.current = true;

      return;
    }

    if (side === SWIPE_SIDE.LEFT) {
      buzz(BUZZ.MEDIUM);
      doors.left(id, CATCH_UP_LEFT.SKIPPED);

      return;
    }

    if (sending.kind === CATCH_UP_SEND.ALREADY_SENT) {
      buzz(BUZZ.MEDIUM);
      doors.left(id, CATCH_UP_LEFT.SENT);

      return;
    }

    if (sending.kind === CATCH_UP_SEND.SENDS && answer.send(sending.draft)) {
      doors.left(id, CATCH_UP_LEFT.SENT);

      return;
    }

    refused.current = true;
  };

  const gone = () => {
    setSentDraft(undefined);

    if (!refused.current) {
      doors.gone(id);

      return;
    }

    refused.current = false;
    doors.returning(id, card.current?.bringBack());
    doors.gone(id);
  };

  const sendFromComposer = async (typed: string): Promise<boolean> => {
    const next = catchUpSend(messages, { ...draft, note: typed }, sentInRun);

    if (next.kind !== CATCH_UP_SEND.SENDS) {
      setTold(true);
      buzz(BUZZ.WARNING);

      return false;
    }

    setSentDraft(next.draft);

    return new Promise<boolean>((resolve) => {
      leavingAs.current = { left: CATCH_UP_LEFT.SENT, draft: next.draft, resolve };
      void card.current?.commit(SWIPE_SIDE.RIGHT).then((went) => {
        if (went === true) return;
        leavingAs.current = undefined;
        setSentDraft(undefined);
        buzz(BUZZ.WARNING);
        resolve(false);
      });
    });
  };

  const { laterMenu } = thread;

  const { copyLink, mark } = inboxItemMenu({
    unread: isUnread(item),
    onCopyLink: () =>
      keeping.copyWords(
        linkOf(
          { kind: LINK_DESTINATION.INBOX_ITEM, taskId: task?.id, itemId: item.id },
          thread.workspaceStep,
        ),
      ),
    onMark: (unread) => inboxActs.mark(inboxRowOf(item), unread),
  });

  const cardMenu: BarMenu = {
    ...MORE,
    choices: [],
    actions: [],
    groups: [
      {
        items: [
          { label: CATCH_UP_WORDS.OPEN_THREAD, symbol: GLYPH.THREAD, onPress: openThread },
          copyLink,
        ],
      },
      {
        items: [mark, laterMenu],
      },
    ],
  };

  return thread.withPictures(
    <>
      <DeckChatPlace item={listed.item} place={chatPlace} />
      <DeckBarMenu id={id} menu={cardMenu} />
      <DeckSwipeCard
        ref={card}
        label={thread.title}
        right={{
          title:
            sending.kind === CATCH_UP_SEND.ALREADY_SENT ? CATCH_UP_WORDS.SENT : CATCH_UP_WORDS.SEND,
          detail: sending.kind === CATCH_UP_SEND.SENDS ? sending.detail : undefined,
          glyph: RIGHT_FACE_GLYPH,
        }}
        left={LEFT_FACE}
        rightBlocked={sending.kind === CATCH_UP_SEND.BLOCKED ? { title: sending.words } : undefined}
        swipeEnabled={swipeCardDragEnabled({ dictating, composerFocused, keyboardUp })}
        onCommit={committed}
        onCancel={(side, blocked) => {
          if (side === SWIPE_SIDE.RIGHT && blocked) setTold(true);
        }}
        onGone={gone}
        style={CARD_STYLE}
        testID="catch-up-card"
      >
        <CatchUpFace>
          <CatchUpCard
            title={thread.title}
            opening={folded ? undefined : thread.opening}
            messages={shownMessages}
            replies={chatRoot === undefined ? thread.replies : { root: chatRoot }}
            earlier={earlier}
            newFrom={fold.newFrom}
            older={folded ? undefined : older}
            foot={
              <DeckComposer
                id={id}
                item={item}
                answer={answer}
                place={{
                  workspaceId: thread.workspaceId,
                  taskId: task?.id,
                  repository: holderRepository(thread.holder),
                }}
                doors={thread.askDoors}
                askInThread
                inDeck
                sendable={sending.kind === CATCH_UP_SEND.SENDS}
                onSend={sendFromComposer}
                onFocusChange={setComposerFocused}
                onDictatingChange={setDictating}
              />
            }
            asking={
              thread.asking === undefined || refusal === undefined
                ? thread.asking
                : {
                    ...thread.asking,
                    card: (
                      <>
                        {thread.asking.card}
                        <NativeAskNote words={refusal} />
                      </>
                    ),
                  }
            }
            {...thread.drawing}
          />
        </CatchUpFace>
      </DeckSwipeCard>
      {thread.later.sheet}
      {thread.reacting.sheet}
      {thread.rawText.sheet}
    </>,
  );
}

const DeckCard = memo(function DeckCard({
  id,
  sentInRun,
  keyboardUp,
  doors,
}: {
  readonly id: string;
  readonly sentInRun: boolean;
  readonly keyboardUp: boolean;
  readonly doors: DeckDoors;
}) {
  const { listed, readerId } = useInboxThread(id);

  if (listed === undefined) return null;

  return (
    <DeckThreadCard
      listed={listed}
      readerId={readerId}
      sentInRun={sentInRun}
      keyboardUp={keyboardUp}
      doors={doors}
    />
  );
});

function FocusedCatchUpDeck(props: Omit<ComponentProps<typeof CatchUpDeck>, "active">) {
  return <CatchUpDeck {...props} active={useIsFocused()} />;
}

function useCatchUpRun(startId: string | undefined, agentId: string | undefined) {
  const needsYou = useInboxNeedsYou();
  const { landed, read } = needsYou;

  const entries = useMemo(
    () => (agentId === undefined ? needsYou.entries : agentFeedEntries(needsYou.entries, agentId)),
    [needsYou.entries, agentId],
  );

  const readerId = useAppState(selectAccountId);
  const now = useMinute();

  const whole = landed && read.retryThreads === undefined;

  const stillAsks = useMemo(
    () => (whole ? new Set(catchUpAsks(entries, readerId, now)) : undefined),
    [whole, entries, readerId, now],
  );

  const stillOpen = useMemo(
    () => (whole ? new Set(catchUpOpenAsks(entries, readerId)) : undefined),
    [whole, entries, readerId],
  );

  const [run, setHeld] = useState<CatchUpRun | undefined>(() =>
    stillAsks !== undefined && (startId === undefined || stillAsks.has(startId))
      ? catchUpRun([...stillAsks], startId)
      : undefined,
  );

  const missingStart =
    run === undefined &&
    startId !== undefined &&
    stillAsks !== undefined &&
    !stillAsks.has(startId);

  let shown = run;

  if (shown === undefined && stillAsks !== undefined && !missingStart) {
    shown = catchUpRun([...stillAsks], startId);
    setHeld(shown);
  }

  const setRun = useCallback(
    (change: (run: CatchUpRun) => CatchUpRun) =>
      setHeld((was) => (was === undefined ? was : change(was))),
    [],
  );

  return { run: shown, stillAsks, stillOpen, missingStart, setRun, read };
}

function useBehindReady(): boolean {
  const stood = usePushStood();
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    if (stood) return;
    const timer = setTimeout(() => setFallback(true), BEHIND_FALLBACK_MS);

    return () => clearTimeout(timer);
  }, [stood]);

  return stood || fallback;
}

const THREADS_NOT_READ = readFailedWords("your Manager threads");

function inboxNotRead({ standing, retry, retryThreads }: InboxFeedRead): ReactNode {
  if (standing === HELD_STANDING.NEVER_FAILED) {
    return <FeedNotRead title={INBOX_NOT_READ} onRetry={retry} />;
  }

  if (retryThreads === undefined) return undefined;

  return <FeedNotRead title={THREADS_NOT_READ} onRetry={retryThreads} />;
}

function CatchUpReading({ read }: { readonly read: InboxFeedRead }) {
  return (
    <>
      <Stack.Screen options={{ title: CATCH_UP_WORDS.TITLE }} />
      <Screen>
        {inboxNotRead(read) ?? (
          <EmptyState title={CATCH_UP_WORDS.READING} symbol={GLYPH.ACTIVITY} loading />
        )}
      </Screen>
    </>
  );
}

export function CatchUpScreen() {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const later = useLater();
  const unsent = useUnsentSends();

  const { item: startId, agent: agentId } = useLocalSearchParams<{
    item?: string;
    agent?: string;
  }>();

  const { run, stillAsks, stillOpen, missingStart, setRun, read } = useCatchUpRun(startId, agentId);

  usePushTargetReady(IOS_CATCH_UP_ROUTE, run !== undefined);

  const behindReady = useBehindReady();
  const [leaving, setLeaving] = useState<string | undefined>(undefined);
  const [flying, setFlying] = useState<string | undefined>(undefined);
  const [restoring, setRestoring] = useState<ReadonlySet<string>>(() => new Set());
  const [undoLater, setUndoLater] = useState<ReadonlyMap<string, LaterSubject>>(() => new Map());

  const [keyboardUp, setKeyboardUp] = useState(false);
  const [cardMenu, setCardMenu] = useState<CardMenu | undefined>(undefined);
  const cards = useRef(new Map<string, CardDoor>());
  const redirected = useRef(false);
  const heldRoute = useHeldRoute();
  const barRoom = useBarRoom();
  const frontRef = useRef<string | undefined>(undefined);
  const steppedRef = useRef<string | undefined>(undefined);
  const pressGate = useRef(catchUpPressGate());

  const press = useCallback(async (side: SwipeSide) => {
    const front = frontRef.current;

    if (front === undefined) return;
    const door = cards.current.get(front);

    await pressGate.current.press(
      front,
      () => door?.card.current?.commit(side),
      () => {
        buzz(BUZZ.WARNING);

        if (side === SWIPE_SIDE.RIGHT) door?.refuse();
      },
    );
  }, []);

  useEffect(() => {
    if (!missingStart || startId === undefined || redirected.current) return;
    redirected.current = true;
    const route = heldRoute(iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: startId }));

    movePushOpen(IOS_CATCH_UP_ROUTE, route);
    router.replace(onOwnTab(route));
  }, [missingStart, startId, router, onOwnTab, heldRoute]);

  const doors = useMemo(
    (): DeckDoors => ({
      keep: (id, door) => {
        if (door === undefined) cards.current.delete(id);
        else cards.current.set(id, door);
      },
      left: (id, left, subject) => {
        lowerKeyboard();
        pressGate.current.left(id);
        setRun((was) => catchUpLeave(was, id, left));
        setLeaving(id);
        setFlying(id);
        setRestoring((was) => {
          if (!was.has(id)) return was;
          const next = new Set(was);
          next.delete(id);

          return next;
        });
        setUndoLater((was) => {
          if (left === CATCH_UP_LEFT.LATER && subject !== undefined) {
            return new Map(was).set(id, subject);
          }

          if (!was.has(id)) return was;
          const next = new Map(was);
          next.delete(id);

          return next;
        });
      },
      gone: (id) => {
        pressGate.current.gone(id);
        setFlying((was) => (was === id ? undefined : was));
      },
      returning: (id, back) => {
        pressGate.current.returning(id, back);
      },
    }),
    [setRun],
  );

  useEffect(() => {
    if (stillAsks === undefined) return;
    setRestoring((was) => {
      if (was.size === 0) return was;
      const pending = [...was].filter((id) => !stillAsks.has(id));

      return pending.length === was.size ? was : new Set(pending);
    });
  }, [stillAsks]);

  const deck = run === undefined ? undefined : catchUpDeck(run, stillAsks, restoring, stillOpen);
  const front = deck?.front;

  useLayoutEffect(() => {
    frontRef.current = front;
  });

  const nextBack = run === undefined ? undefined : catchUpBack(run, stillAsks, stillOpen);
  const nextBackId = nextBack?.id;

  useEffect(() => {
    steppedRef.current = undefined;
  }, [nextBackId]);

  const caughtUp = front === undefined;
  const remaining = deck?.remaining ?? 0;
  const closes = run !== undefined && run.left.size > 0;

  const options = useMemo(
    () => ({
      title: remaining > 0 ? catchUpLeftWords(remaining) : CATCH_UP_WORDS.TITLE,
      headerBackVisible: !closes,
      headerLargeTitleEnabled: false,
      fullScreenGestureEnabled: caughtUp,
    }),
    [remaining, closes, caughtUp],
  );

  const acts = useMemo(
    () =>
      caughtUp
        ? [
            {
              label: CATCH_UP_WORDS.DONE,
              onPress: () => {
                if (router.canGoBack()) router.back();

                if (agentId === undefined)
                  router.navigate(appSidebarNow() ? SPLIT_TAB.TASKS : SPLIT_TAB.AGENTS);
              },
              primary: true,
            },
          ]
        : [
            { label: CATCH_UP_WORDS.SKIP, onPress: () => void press(SWIPE_SIDE.LEFT) },
            {
              label: CATCH_UP_WORDS.SEND,
              onPress: () => void press(SWIPE_SIDE.RIGHT),
              primary: true,
            },
          ],
    [caughtUp, press, router, agentId],
  );

  const delivery = useMemo(
    () => (run === undefined ? undefined : catchUpDelivery(run.sent, unsent)),
    [run, unsent],
  );

  const openDraftsAction = useMemo(
    () =>
      delivery !== undefined && delivery.failed > 0
        ? {
            label: DRAFTS_AND_SENT_WORDS,
            look: BUTTON_LOOK.BORDERED,
            onPress: () => router.push(onOwnTab(DRAFTS_ROUTE)),
          }
        : undefined,
    [delivery, router, onOwnTab],
  );

  if (run === undefined || deck === undefined) return <CatchUpReading read={read} />;

  const backShown = nextBack !== undefined && flying === undefined;

  const frontMenu =
    cardMenu !== undefined && cardMenu.id === deck.front ? cardMenu.menu : undefined;

  const slots = catchUpSlots(run.order, {
    front: deck.front,
    behind: deck.behind,
    leaving,
    flying,
    behindReady,
  });

  const stepBack = () => {
    if (nextBack === undefined || flying !== undefined || steppedRef.current === nextBack.id) {
      return;
    }

    steppedRef.current = nextBack.id;
    buzz(BUZZ.LIGHT);

    if (run.left.get(nextBack.id) === CATCH_UP_LEFT.LATER) {
      const subject = undoLater.get(nextBack.id);

      if (subject !== undefined) later.remove(subject);
      setRestoring((was) => new Set(was).add(nextBack.id));
    }

    setUndoLater((was) => {
      if (!was.has(nextBack.id)) return was;
      const next = new Map(was);
      next.delete(nextBack.id);

      return next;
    });
    setRun((was) =>
      catchUpBack(was, stillAsks, stillOpen)?.id === nextBack.id
        ? catchUpUndo(was, stillAsks, stillOpen)
        : was,
    );
    setLeaving(undefined);
    pressGate.current.returning(
      nextBack.id,
      cards.current.get(nextBack.id)?.card.current?.bringBack(),
    );
  };

  return (
    <FacesAtRest>
      <Stack.Screen options={options} />
      {closes ? (
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button
            icon={glyphSymbol(GLYPH.CLOSE)}
            accessibilityLabel={CATCH_UP_WORDS.CLOSE}
            onPress={() => router.back()}
          >
            {CATCH_UP_WORDS.CLOSE}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}
      {backShown || frontMenu !== undefined ? (
        <Stack.Toolbar placement="right">
          {backShown ? (
            <Stack.Toolbar.Button
              icon={glyphSymbol(GLYPH.UNDO)}
              accessibilityLabel={nextBack.label}
              onPress={stepBack}
            >
              {nextBack.label}
            </Stack.Toolbar.Button>
          ) : null}
          {frontMenu === undefined ? null : stackBarMenu(frontMenu)}
        </Stack.Toolbar>
      ) : null}
      <FocusedCatchUpDeck
        barRoom={barRoom}
        onKeyboardChange={setKeyboardUp}
        end={
          <CatchUpEnd
            title={CATCH_UP_WORDS.CAUGHT_UP}
            description={catchUpTally(deck, delivery)}
            symbol={GLYPH.CHECK}
            shown={caughtUp}
            action={openDraftsAction}
          />
        }
        acts={acts}
        testID="catch-up-deck"
      >
        <DeckMenu value={setCardMenu}>
          <DeckFront value={deck.front}>
            <DeckFlying value={flying !== undefined}>
              {slots.map((id) => (
                <CatchUpSlot key={id} front={id === deck.front}>
                  <DeckCard
                    id={id}
                    sentInRun={run.sent.has(id)}
                    keyboardUp={keyboardUp}
                    doors={doors}
                  />
                </CatchUpSlot>
              ))}
            </DeckFlying>
          </DeckFront>
        </DeckMenu>
      </FocusedCatchUpDeck>
    </FacesAtRest>
  );
}
