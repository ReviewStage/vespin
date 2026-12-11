import {
  CATCH_UP_LEFT,
  CATCH_UP_SEND,
  CATCH_UP_WORDS,
  type CatchUpLeft,
  type CatchUpRun,
  catchUpAsks,
  catchUpDeck,
  catchUpDraft,
  catchUpLeave,
  catchUpLeftWords,
  catchUpNewFrom,
  catchUpRun,
  catchUpSend,
  catchUpTally,
  catchUpUndo,
} from "@repo/features/catch-up-model";
import { INBOX_BOX_WORDS } from "@repo/features/inbox-ask-words";
import type { InboxDraft } from "@repo/features/inbox-draft";
import { holderName, knownAsk } from "@repo/features/inbox-list-model";
import { type InboxItem, openAskOf } from "@repo/features/inbox-wire";
import { iosAppRouteOf } from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { selectAccountId } from "@repo/host/app-state-reads";
import {
  AskNote,
  BUZZ,
  buzz,
  CatchUpCard,
  CatchUpComposer,
  CatchUpDeck,
  CatchUpEnd,
  CatchUpFace,
  CatchUpSlot,
  EmptyState,
  GLYPH,
  glyphSymbol,
  type PillFieldHandle,
  Screen,
  SWIPE_SIDE,
  SwipeCard,
  type SwipeCardHandle,
  type SwipeSide,
  useMinute,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Predicate } from "effect";
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { type InboxThreadHeld, useInboxThread } from "../inbox/use-inbox.js";
import { type InboxFeedRead, useInboxNeedsYou } from "../inbox/use-inbox-feed.js";
import { type ThreadAnswer, useThreadAnswer, useThreadDraft } from "../inbox/use-thread-answer.js";
import { useReplyDrawnCount } from "../reply-drawn.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { SPLIT_TAB } from "../split-route.js";
import { useOnOwnTab } from "../tab-route.js";
import { useBarRoom } from "../use-bar-room.js";
import type { AskSeen } from "./inbox-ask.js";
import { inboxNotRead, olderLine, useThreadDrawn } from "./inbox-screens.js";

interface CardDoor {
  readonly card: RefObject<SwipeCardHandle | null>;
  readonly field: RefObject<PillFieldHandle | null>;
  readonly refuse: () => void;
}

interface DeckDoors {
  readonly keep: (id: string, door: CardDoor | undefined) => void;
  readonly left: (id: string, left: CatchUpLeft) => void;
  readonly gone: (id: string) => void;
  readonly focusChange: (id: string, focused: boolean) => void;
  readonly send: () => void;
}

const CARD_STYLE = { flex: 1 } as const;

const RIGHT_FACE_GLYPH = GLYPH.CHECK;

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

function DeckThreadCard({
  listed,
  readerId,
  front,
  typing,
  doors,
}: {
  readonly listed: InboxThreadHeld;
  readonly readerId: string | undefined;
  readonly front: boolean;
  readonly typing: boolean;
  readonly doors: DeckDoors;
}) {
  const stored = useThreadAnswer({ ...listed, glance: true }, readerId);
  const [own, setOwn] = useState(false);
  const [told, setTold] = useState(false);
  const seen = own ? undefined : catchUpDraft;

  useReplyDrawnCount(listed.item.thread);

  const answer: ThreadAnswer = {
    ...stored,
    onDraft: (next) => {
      setOwn(true);
      setTold(false);
      stored.onDraft(Predicate.isFunction(next) ? (now) => next(shownOf(seen, item, now)) : next);
    },
  };

  const thread = useThreadDrawn(listed, readerId, answer, seen);
  const card = useRef<SwipeCardHandle>(null);
  const field = useRef<PillFieldHandle>(null);
  const refused = useRef(false);
  const { item } = thread;
  const id = item.id;
  const messages = item.thread ?? [];
  const draft = shownOf(seen, item, useThreadDraft(stored).draft);
  const { keep } = doors;

  useEffect(() => {
    keep(id, { card, field, refuse: () => setTold(true) });

    return () => keep(id, undefined);
  }, [id, keep]);

  const sending = catchUpSend(messages, draft);
  const refusal = told && sending.kind === CATCH_UP_SEND.BLOCKED ? sending.words : undefined;

  const writer = (thread.messages.find((message) => message.writer.agent) ?? thread.messages[0])
    ?.writer;

  if (writer === undefined) return null;

  const committed = (side: SwipeSide) => {
    if (side === SWIPE_SIDE.LEFT) {
      doors.left(id, CATCH_UP_LEFT.SKIPPED);

      return;
    }

    if (sending.kind === CATCH_UP_SEND.SENDS && answer.send(sending.draft)) {
      doors.left(id, CATCH_UP_LEFT.SENT);

      return;
    }

    refused.current = true;
  };

  const gone = () => {
    if (!refused.current) {
      doors.gone(id);

      return;
    }

    refused.current = false;
    void card.current?.bringBack();
  };

  const names =
    thread.task === undefined ? [holderName(thread.holder)] : [thread.task.name, thread.agentName];

  const placeholder =
    thread.asking === undefined
      ? INBOX_BOX_WORDS.REPLY_PLACEHOLDER
      : INBOX_BOX_WORDS.NOTE_PLACEHOLDER;

  return thread.withPictures(
    <>
      <SwipeCard
        ref={card}
        label={thread.title}
        right={{
          title: CATCH_UP_WORDS.SEND,
          detail: sending.kind === CATCH_UP_SEND.SENDS ? sending.detail : undefined,
          glyph: RIGHT_FACE_GLYPH,
        }}
        left={LEFT_FACE}
        rightBlocked={sending.kind === CATCH_UP_SEND.BLOCKED ? { title: sending.words } : undefined}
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
            pill={{ writer, names }}
            messages={thread.messages}
            newFrom={catchUpNewFrom(item, readerId)}
            older={olderLine(thread.older, thread.carried)}
            onSend={front && typing ? doors.send : undefined}
            sendLabel={CATCH_UP_WORDS.SEND}
            foot={
              <CatchUpComposer
                ref={field}
                words={draft.note}
                onWords={(note) => answer.onDraft((now) => ({ ...now, note }))}
                placeholder={placeholder}
                focused={front && typing}
                onFocusChange={(focused) => doors.focusChange(id, focused)}
                testID={front ? "catch-up-composer-field" : undefined}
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
      </SwipeCard>
      {thread.later.sheet}
      {thread.reacting.sheet}
    </>,
  );
}

function DeckCard({
  id,
  front,
  typing,
  doors,
}: {
  readonly id: string;
  readonly front: boolean;
  readonly typing: boolean;
  readonly doors: DeckDoors;
}) {
  const { listed, readerId } = useInboxThread(id);

  if (listed === undefined) return null;

  return (
    <DeckThreadCard
      listed={listed}
      readerId={readerId}
      front={front}
      typing={typing}
      doors={doors}
    />
  );
}

function useCatchUpRun(startId: string | undefined) {
  const { entries, landed, read } = useInboxNeedsYou();
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const now = useMinute();
  const [run, setHeld] = useState<CatchUpRun | undefined>(undefined);

  const whole = landed && read.retryThreads === undefined;

  const stillAsks = useMemo(
    () => (whole ? new Set(catchUpAsks(entries, readerId, now)) : undefined),
    [whole, entries, readerId, now],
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

  return { run: shown, stillAsks, missingStart, setRun, read };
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
  const active = useIsFocused();
  const onOwnTab = useOnOwnTab();
  const { item: startId } = useLocalSearchParams<{ item?: string }>();
  const { run, stillAsks, missingStart, setRun, read } = useCatchUpRun(startId);
  const [leaving, setLeaving] = useState<string | undefined>(undefined);
  const [gone, setGone] = useState<string | undefined>(undefined);
  const [keyboardUp, setKeyboardUp] = useState(false);
  const [focusedId, setFocusedId] = useState<string | undefined>(undefined);
  const cards = useRef(new Map<string, CardDoor>());
  const redirected = useRef(false);
  const barRoom = useBarRoom();
  const typing = keyboardUp || focusedId !== undefined;
  const frontRef = useRef<string | undefined>(undefined);
  const typingRef = useRef(typing);

  const press = useCallback(async (side: SwipeSide) => {
    const front = frontRef.current;

    if (front === undefined) return;
    const door = cards.current.get(front);
    const went = await door?.card.current?.commit(side);

    if (went === true) return;
    buzz(BUZZ.WARNING);

    if (side === SWIPE_SIDE.RIGHT) door?.refuse();
  }, []);

  useEffect(() => {
    if (!missingStart || startId === undefined || redirected.current) return;
    redirected.current = true;
    router.replace(onOwnTab(iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: startId })));
  }, [missingStart, startId, router, onOwnTab]);

  const doors = useMemo(
    (): DeckDoors => ({
      keep: (id, door) => {
        if (door === undefined) cards.current.delete(id);
        else cards.current.set(id, door);
      },
      left: (id, left) => {
        setRun((was) => catchUpLeave(was, id, left));
        setLeaving(id);
        setGone(undefined);
      },
      gone: setGone,
      focusChange: (id, focused) => {
        setFocusedId((was) => (focused ? id : was === id ? undefined : was));
      },
      send: () => void press(SWIPE_SIDE.RIGHT),
    }),
    [setRun, press],
  );

  const deck = run === undefined ? undefined : catchUpDeck(run, stillAsks);
  const front = deck?.front;

  useLayoutEffect(() => {
    typingRef.current = typing;
    frontRef.current = front;
  });

  useEffect(() => {
    if (!typingRef.current) return;

    if (front === undefined) {
      setFocusedId(undefined);

      return;
    }

    cards.current.get(front)?.field.current?.focus();
  }, [front]);

  if (run === undefined || deck === undefined) return <CatchUpReading read={read} />;

  const undoable = run.undo !== undefined && (stillAsks === undefined || stillAsks.has(run.undo));

  const undoShown = undoable && gone === run.undo;
  const closes = run.left.size > 0;
  const mounted = new Set([deck.front, deck.behind, leaving]);

  const undo = () => {
    const back = run.undo;

    if (back === undefined || !undoable) return;
    setRun(catchUpUndo);
    setGone(undefined);
    void cards.current.get(back)?.card.current?.bringBack();
  };

  const done = () => {
    if (router.canGoBack()) router.back();
    router.navigate(APP_SIDEBAR ? SPLIT_TAB.TASKS : SPLIT_TAB.AGENTS);
  };

  const acts =
    deck.front === undefined
      ? [{ label: CATCH_UP_WORDS.DONE, onPress: done, primary: true }]
      : [
          { label: CATCH_UP_WORDS.SKIP, onPress: () => void press(SWIPE_SIDE.LEFT) },
          {
            label: CATCH_UP_WORDS.SEND,
            onPress: () => void press(SWIPE_SIDE.RIGHT),
            primary: true,
          },
        ];

  return (
    <>
      <Stack.Screen
        options={{
          title: deck.remaining > 0 ? catchUpLeftWords(deck.remaining) : CATCH_UP_WORDS.TITLE,
          headerBackVisible: !closes,
          headerLargeTitleEnabled: false,
          gestureEnabled: deck.front === undefined,
        }}
      />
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
      {undoShown ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button accessibilityLabel={CATCH_UP_WORDS.UNDO} onPress={undo}>
            {CATCH_UP_WORDS.UNDO}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}
      <CatchUpDeck
        active={active}
        barRoom={barRoom}
        onKeyboardChange={setKeyboardUp}
        end={
          <CatchUpEnd
            title={CATCH_UP_WORDS.CAUGHT_UP}
            description={catchUpTally(deck)}
            symbol={GLYPH.CHECK}
            shown={deck.front === undefined}
          />
        }
        acts={acts}
        testID="catch-up-deck"
      >
        {[...run.order].reverse().map((id) => (
          <CatchUpSlot key={id} front={id === deck.front}>
            {mounted.has(id) ? (
              <DeckCard id={id} front={id === deck.front} typing={typing} doors={doors} />
            ) : null}
          </CatchUpSlot>
        ))}
      </CatchUpDeck>
    </>
  );
}
