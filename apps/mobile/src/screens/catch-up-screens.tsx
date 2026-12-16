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
  catchUpLeave,
  catchUpLeftWords,
  catchUpNewFrom,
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
import { inboxLineMessage } from "@repo/features/inbox-feed-model";
import {
  holderName,
  holderRepository,
  INBOX_READ_MARK,
  isUnread,
  knownAsk,
} from "@repo/features/inbox-list-model";
import { type InboxItem, openAskOf } from "@repo/features/inbox-wire";
import { iosAppRouteOf } from "@repo/features/ios-app-links";
import { type ChatAskPlace, inboxThreadHref } from "@repo/features/ios-chat-ask-route";
import type { LaterSubject } from "@repo/features/later-wire";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import { cardNewLineOf, splittingReadThrough } from "@repo/features/new-line-model";
import { selectAccountId } from "@repo/host/app-state-reads";
import { APP_COMMAND, APP_SHORTCUTS } from "@repo/settings/shortcuts";
import {
  AskNote,
  type BarMenu,
  BUTTON_LOOK,
  BUZZ,
  buzz,
  CATCH_UP_HIGHLIGHT,
  CatchUpCard,
  CatchUpDeck,
  CatchUpEnd,
  CatchUpFace,
  type CatchUpSendPreview,
  CatchUpSlot,
  EmptyState,
  FacesAtRest,
  type FeedCardEarlier,
  feedCardSlice,
  GLYPH,
  glyphSymbol,
  type LongPressGroup,
  ROW_ACTION_TONE,
  Screen,
  SWIPE_PROGRESS_SIDE,
  SWIPE_SIDE,
  SwipeCard,
  type SwipeCardHandle,
  type SwipeProgress,
  type SwipeSide,
  swipeCardDragEnabled,
  useMinute,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Predicate } from "effect";
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import {
  type ComponentProps,
  createContext,
  memo,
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
import { appStateQuery } from "../host/app-state-query.js";
import { useHeldRoute } from "../inbox/use-held-route.js";
import { type InboxThreadHeld, useInboxActs, useInboxThread } from "../inbox/use-inbox.js";
import { type InboxFeedRead, useInboxNeedsYou } from "../inbox/use-inbox-feed.js";
import { type ThreadAnswer, useThreadAnswer, useThreadDraft } from "../inbox/use-thread-answer.js";
import { useUnsentSends } from "../inbox/use-unsent-sends.js";
import { useKeeping } from "../keeping.js";
import { useLater } from "../later/use-later.js";
import { lowerKeyboard } from "../native-interactions-module.js";
import { usePushStood } from "../push-stood.js";
import { useReplyDrawnCount } from "../reply-drawn.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { SPLIT_TAB } from "../split-route.js";
import { useOnOwnTab } from "../tab-route.js";
import { useBarRoom } from "../use-bar-room.js";
import { type AskSeen, ThreadComposer } from "./inbox-ask.js";
import { inboxNotRead, olderLine, useChatAskPlace, useThreadDrawn } from "./inbox-screens.js";

interface CardDoor {
  readonly card: RefObject<SwipeCardHandle | null>;
  readonly refuse: () => void;
}

interface DeckDoors {
  readonly keep: (id: string, door: CardDoor | undefined) => void;
  readonly left: (id: string, left: CatchUpLeft, later?: LaterSubject) => void;
  readonly gone: (id: string) => void;
  readonly returning: (id: string, back: Promise<boolean | undefined> | undefined) => void;
  readonly preview: (id: string, preview: CatchUpSendPreview | undefined) => void;
}

type PlannedLeave =
  | { readonly left: typeof CATCH_UP_LEFT.LATER; readonly subject: LaterSubject }
  | {
      readonly left: typeof CATCH_UP_LEFT.SENT;
      readonly draft: InboxDraft;
      readonly resolve?: ((sent: boolean) => void) | undefined;
    };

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
  keyboardUp,
  revisited,
  doors,
}: {
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
  readonly keyboardUp: boolean;
  readonly revisited: boolean;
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
  const [composerFocused, setComposerFocused] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [sentDraft, setSentDraft] = useState<InboxDraft | undefined>(undefined);
  const [advanced, setAdvanced] = useState(false);
  const [swipeProgress, setSwipeProgress] = useState<SwipeProgress | undefined>(undefined);
  const [revisitEdited, setRevisitEdited] = useState(false);
  const seen = own ? undefined : catchUpDraft;
  const card = useRef<SwipeCardHandle>(null);
  const refused = useRef(false);
  const leavingAs = useRef<PlannedLeave | undefined>(undefined);
  const draft = shownOf(seen, listed.item, useThreadDraft(stored).draft);

  useReplyDrawnCount(listed.item.thread);

  const chatPlace = useRef<ChatAskPlace | undefined>(undefined);

  const openThread = () => {
    const { pathname, params } = inboxThreadHref(listed.item.id, chatPlace.current);

    router.push({ pathname: onOwnTab(pathname), params });
  };

  const leaveForLater = useCallback((subject: LaterSubject) => {
    leavingAs.current = { left: CATCH_UP_LEFT.LATER, subject };
    void card.current?.commit(SWIPE_SIDE.LEFT);
  }, []);

  const messageMenu: readonly LongPressGroup[] = [
    [
      {
        label: CHAT_THREAD_WORDS.REPLY,
        symbol: GLYPH.REPLY_IN_THREAD,
        tone: ROW_ACTION_TONE.NEUTRAL,
        onPress: openThread,
      },
    ],
  ];

  const answer: ThreadAnswer = {
    ...stored,
    onDraft: (next) => {
      setOwn(true);

      if (revisited) setRevisitEdited(true);
      setTold(false);
      stored.onDraft(Predicate.isFunction(next) ? (now) => next(shownOf(seen, item, now)) : next);
    },
  };

  const thread = useThreadDrawn(listed, readerId, answer, seen, {
    messageMenu,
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

  const sending = catchUpSend(messages, sentDraft ?? draft, {
    revisited: revisited || advanced,
    edited: (revisitEdited && !advanced) || sentDraft !== undefined,
  });

  const refusal = told && sending.kind === CATCH_UP_SEND.BLOCKED ? sending.words : undefined;

  const [rootMessage, ...replyMessages] = messages;
  const lineRoot = rootMessage === undefined ? undefined : inboxLineMessage(rootMessage, readerId);
  const lineReplies = replyMessages.map((each) => inboxLineMessage(each, readerId));

  const freshLine = cardNewLineOf({
    root: lineRoot,
    replies: lineReplies,
    unread: isUnread(item),
    readThrough:
      item.readThrough === undefined
        ? null
        : splittingReadThrough(
            lineRoot === undefined ? lineReplies : [lineRoot, ...lineReplies],
            item.readThrough,
          ),
  });

  const slice = feedCardSlice({
    key: id,
    ready: true,
    root: lineRoot,
    replies: replyMessages,
    lineOf: (each) => inboxLineMessage(each, readerId),
    lineNow: freshLine,
    openAskId: openAskOf(messages)?.message.id,
    earlierOpen,
  });

  const hiddenIds = new Set(replyMessages.slice(0, slice.skipped).map((each) => each.id));

  const shownMessages =
    hiddenIds.size === 0
      ? thread.messages
      : thread.messages.filter((message) => !hiddenIds.has(message.id));

  const { older } = thread;

  const earlier: FeedCardEarlier | undefined =
    slice.skipped > 0
      ? { count: slice.skipped, onOpen: () => setEarlierOpen(true) }
      : older.load !== undefined || older.loading || older.failed
        ? {
            count: 1,
            busy: older.loading,
            failed: older.failed,
            onOpen: () => {
              setEarlierOpen(true);

              if (older.failed) older.retry();
              else older.load?.();
            },
          }
        : undefined;

  const freshNewFrom = catchUpNewFrom(item, readerId);

  const newFrom =
    freshNewFrom !== undefined && !hiddenIds.has(freshNewFrom) ? freshNewFrom : undefined;

  const { preview } = doors;

  const sendPreview = useMemo((): CatchUpSendPreview | undefined => {
    if (swipeProgress?.side !== SWIPE_PROGRESS_SIDE.RIGHT) return undefined;

    if (sending.kind === CATCH_UP_SEND.ADVANCES) {
      return {
        active: true,
        ready: swipeProgress.ready,
        blocked: false,
        label: CATCH_UP_WORDS.NEXT,
        detail: undefined,
      };
    }

    return {
      active: true,
      ready: swipeProgress.ready,
      blocked: swipeProgress.blocked || sending.kind === CATCH_UP_SEND.BLOCKED,
      label: CATCH_UP_WORDS.SEND,
      detail: sending.kind === CATCH_UP_SEND.SENDS ? sending.detail : sending.words,
    };
  }, [swipeProgress, sending]);

  useEffect(() => {
    preview(id, sendPreview);

    return () => preview(id, undefined);
  }, [preview, id, sendPreview]);

  const highlight =
    swipeProgress?.side === SWIPE_PROGRESS_SIDE.RIGHT &&
    !swipeProgress.blocked &&
    sending.kind === CATCH_UP_SEND.SENDS
      ? swipeProgress.ready
        ? CATCH_UP_HIGHLIGHT.READY
        : CATCH_UP_HIGHLIGHT.PREPARING
      : CATCH_UP_HIGHLIGHT.NONE;

  const highlightKey =
    highlight === CATCH_UP_HIGHLIGHT.NONE ? 0 : highlight === CATCH_UP_HIGHLIGHT.PREPARING ? 1 : 2;

  const writer = (thread.messages.find((message) => message.writer.agent) ?? thread.messages[0])
    ?.writer;

  if (writer === undefined) return null;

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

    if (sending.kind === CATCH_UP_SEND.ADVANCES) {
      setAdvanced(true);
      buzz(BUZZ.MEDIUM);
      doors.left(id, CATCH_UP_LEFT.SKIPPED);

      return;
    }

    if (sending.kind === CATCH_UP_SEND.SENDS && answer.send(sending.draft)) {
      setSentDraft(sending.draft);
      doors.left(id, CATCH_UP_LEFT.SENT);

      return;
    }

    refused.current = true;
  };

  const gone = () => {
    setSentDraft(undefined);
    setAdvanced(false);
    setSwipeProgress(undefined);

    if (!refused.current) {
      setRevisitEdited(false);
      doors.gone(id);

      return;
    }

    refused.current = false;
    doors.returning(id, card.current?.bringBack());
    doors.gone(id);
  };

  const sendFromComposer = async (typed: string): Promise<boolean> => {
    const next = catchUpSend(messages, { ...draft, note: typed });

    if (next.kind !== CATCH_UP_SEND.SENDS) {
      if (next.kind === CATCH_UP_SEND.BLOCKED) setTold(true);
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

  const names = [task === undefined ? holderName(thread.holder) : thread.agentName];

  const unread = isUnread(item);
  const { laterMenu } = thread;

  const pillMenu: BarMenu = {
    label: names.join(" · "),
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
            onPress: () => inboxActs.mark(inboxRowOf(item), !unread),
          },
          laterMenu,
        ],
      },
    ],
  };

  return thread.withPictures(
    <>
      <DeckChatPlace item={listed.item} place={chatPlace} />
      <DeckSwipeCard
        ref={card}
        label={thread.title}
        right={{
          title:
            sending.kind === CATCH_UP_SEND.ADVANCES ? CATCH_UP_WORDS.NEXT : CATCH_UP_WORDS.SEND,
          detail: sending.kind === CATCH_UP_SEND.SENDS ? sending.detail : undefined,
          glyph: RIGHT_FACE_GLYPH,
        }}
        left={LEFT_FACE}
        rightBlocked={sending.kind === CATCH_UP_SEND.BLOCKED ? { title: sending.words } : undefined}
        swipeEnabled={swipeCardDragEnabled({ dictating, composerFocused, keyboardUp })}
        rightOverlay={false}
        highlightKey={highlightKey}
        onCommit={committed}
        onCancel={(side, blocked) => {
          if (side === SWIPE_SIDE.RIGHT && blocked) setTold(true);
        }}
        onGone={gone}
        onSwipe={setSwipeProgress}
        style={CARD_STYLE}
        testID="catch-up-card"
      >
        <CatchUpFace highlight={highlight}>
          <CatchUpCard
            pill={{ writer, names, menu: pillMenu }}
            title={thread.title}
            opening={thread.opening}
            messages={shownMessages}
            replies={thread.replies}
            earlier={earlier}
            newFrom={newFrom}
            older={olderLine(thread.older, thread.carried)}
            foot={
              <DeckComposer
                id={id}
                item={item}
                answer={answer}
                agentName={thread.agentName}
                place={{
                  workspaceId: thread.workspaceId,
                  taskId: task?.id,
                  repository: holderRepository(thread.holder),
                }}
                doors={thread.askDoors}
                askInThread
                inColumn
                allowNewThread={false}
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
                        <AskNote words={refusal} />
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
    </>,
  );
}

const DeckCard = memo(function DeckCard({
  id,
  keyboardUp,
  revisited,
  doors,
}: {
  readonly id: string;
  readonly keyboardUp: boolean;
  readonly revisited: boolean;
  readonly doors: DeckDoors;
}) {
  const { listed, readerId } = useInboxThread(id);

  if (listed === undefined) return null;

  return (
    <DeckThreadCard
      listed={listed}
      readerId={readerId}
      keyboardUp={keyboardUp}
      revisited={revisited}
      doors={doors}
    />
  );
});

function FocusedCatchUpDeck(props: Omit<ComponentProps<typeof CatchUpDeck>, "active">) {
  return <CatchUpDeck {...props} active={useIsFocused()} />;
}

function useCatchUpRun(startId: string | undefined) {
  const { entries, landed, read } = useInboxNeedsYou();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });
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
  const { item: startId } = useLocalSearchParams<{ item?: string }>();
  const { run, stillAsks, stillOpen, missingStart, setRun, read } = useCatchUpRun(startId);
  const behindReady = useBehindReady();
  const [leaving, setLeaving] = useState<string | undefined>(undefined);
  const [flying, setFlying] = useState<string | undefined>(undefined);
  const [restoring, setRestoring] = useState<ReadonlySet<string>>(() => new Set());
  const [revisited, setRevisited] = useState<ReadonlySet<string>>(() => new Set());
  const [undoLater, setUndoLater] = useState<ReadonlyMap<string, LaterSubject>>(() => new Map());

  const [keyboardUp, setKeyboardUp] = useState(false);

  const [sendPreview, setSendPreview] = useState<
    { readonly id: string; readonly preview: CatchUpSendPreview } | undefined
  >(undefined);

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
    router.replace(
      onOwnTab(heldRoute(iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: startId }))),
    );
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
        setRevisited((was) => {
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
      preview: (id, next) => {
        setSendPreview((was) => {
          if (next === undefined) return was?.id === id ? undefined : was;

          return { id, preview: next };
        });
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

  const kept = useMemo(() => {
    if (restoring.size === 0 || stillAsks === undefined) return undefined;
    const missing = new Set([...restoring].filter((id) => !stillAsks.has(id)));

    return missing.size === 0 ? undefined : missing;
  }, [restoring, stillAsks]);

  const deck = run === undefined ? undefined : catchUpDeck(run, stillAsks, kept);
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
      gestureEnabled: caughtUp,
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
                router.navigate(APP_SIDEBAR ? SPLIT_TAB.TASKS : SPLIT_TAB.AGENTS);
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
    [caughtUp, press, router],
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
    setRevisited((was) => (was.has(nextBack.id) ? was : new Set(was).add(nextBack.id)));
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
      {backShown ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button accessibilityLabel={nextBack.label} onPress={stepBack}>
            {nextBack.label}
          </Stack.Toolbar.Button>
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
        sendPreview={
          sendPreview !== undefined && (sendPreview.id === deck.front || sendPreview.id === flying)
            ? sendPreview.preview
            : undefined
        }
        testID="catch-up-deck"
      >
        <DeckFront value={deck.front}>
          <DeckFlying value={flying !== undefined}>
            {slots.map((id) => (
              <CatchUpSlot key={id} front={id === deck.front}>
                <DeckCard
                  id={id}
                  keyboardUp={keyboardUp}
                  revisited={revisited.has(id) || run.recalled.has(id)}
                  doors={doors}
                />
              </CatchUpSlot>
            ))}
          </DeckFlying>
        </DeckFront>
      </FocusedCatchUpDeck>
    </FacesAtRest>
  );
}
