import { CATCH_UP_WORDS } from "@repo/features/catch-up-model";
import {
  DECK_START,
  type DeckPlace,
  type DeckTrail,
  deckCardAsk,
  deckPassAgain,
  deckSkipped,
  deckTrailBack,
  deckTrailCard,
  deckTrailed,
  deckTrailForward,
  deckTrailStart,
  deckView,
} from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { FEED_ENTRY } from "@repo/features/inbox-feed-model";
import type { InboxAnyHolder } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { dismissedWords } from "@repo/features/inbox-write-words";
import { setupThreadCard } from "@repo/features/setup-card-model";
import { APP_COMMAND, APP_SHORTCUTS, commandKeys } from "@repo/settings/shortcuts";
import {
  CARD_FLING,
  CARD_STACK_LOOK,
  CardStack,
  type CardStackAct,
  type CardStackPlace,
  EmptyState,
} from "@repo/ui";
import { GLYPH, MailOpenIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { Fragment, type ReactNode, useContext, useState } from "react";
import { FOCUSED_OFFER, useAppCommand } from "../app-commands.js";
import { CatchUpPicksContext } from "./catch-up-picks.js";
import { type DeckSent, DeckSentContext } from "./deck-sent.js";
import { OptionKeysContext } from "./inbox-ask-controls.js";
import { deckCardLater, laterDeckCard } from "./inbox-deck-done.js";
import {
  focusReplyIn,
  InboxFocusCard,
  sendReplyIn,
  toggleEntryRead,
  useReadWhileShown,
  wordsSelected,
} from "./inbox-feed.js";
import { FocusCaughtUp } from "./inbox-focus-caught-up.js";
import { useFocusSteps } from "./inbox-focus-steps.js";
import { BareInboxZeroContext, INBOX_ZERO_VIEW, InboxZero } from "./inbox-zero.js";
import { KeysSheet, type SheetGroup } from "./keys-sheet.js";
import { useItemLaters, useMessageLaters } from "./message-later.js";
import {
  type InboxDeckCard,
  type InboxDeckHostProps,
  useInboxDeckHost,
} from "./use-inbox-deck-host.js";

const FOCUS_WORDS = {
  STACK: "Inbox cards",
  PREVIOUS: "Previous card",
  NEXT: "Skip to the next card",
  DISMISS_ASK: "Dismiss ask",
  MARK_READ: "Mark read",
  LATER: "Later",
  SKIP: "Skip",
  FAILED_TITLE: "Couldn't load your Inbox",
  RETRY: "Try again",
  KEYS_GROUP: "Focus",
  KEY_SKIP: "Skip to the next card",
  KEY_PREVIOUS: "Previous card",
  KEY_MARK_READ: "Mark read and go to the next card",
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
      { label: FOCUS_WORDS.DISMISS_ASK, chord: APP_SHORTCUTS[APP_COMMAND.RESOLVE].chord },
      { label: FOCUS_WORDS.KEY_MARK_READ, chord: APP_SHORTCUTS[APP_COMMAND.RESOLVE].chord },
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

function deckPlace(count: number, at: number): CardStackPlace | undefined {
  return at < 0 || at >= count ? undefined : { at: at + 1, total: count };
}

function stackShown(frame: HTMLElement | null): boolean {
  return frame !== null && frame.closest("[hidden]") === null;
}

export interface FocusFinish {
  readonly label: string;
  readonly icon: React.JSX.Element;
  readonly asks: boolean;
  readonly onAct: () => void;
}

export interface FocusStanding {
  readonly left: number;
  readonly back?: (() => void) | undefined;
  readonly finish?: FocusFinish | undefined;
}

function takesReply(card: InboxDeckCard, whole: ReadonlyMap<string, InboxItem>): boolean {
  return (
    card.kind !== FEED_ENTRY.TASK_THREAD ||
    setupThreadCard(whole.get(card.item.id)?.thread ?? []) === undefined
  );
}

interface FocusProps extends InboxDeckHostProps {
  readonly whole: ReadonlyMap<string, InboxItem>;
  readonly reading: boolean;
  readonly failed: boolean;
  readonly onRetry: () => void;
  readonly head: ReactNode;
  readonly phoneHead?: ((standing: FocusStanding) => ReactNode) | undefined;
  readonly onLeave: () => void;
  readonly toFeed: (() => void) | undefined;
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
  head: wideHead,
  phoneHead,
  onViewThread,
  onLeave,
  toFeed,
  managerId,
}: FocusProps): React.JSX.Element {
  const {
    frame,
    now,
    pending,
    cards,
    hadCards,
    doors,
    deck,
    setDeck,
    finishCard,
    readCard,
    sendCard,
    holds,
    keyed,
  } = useInboxDeckHost({ groups, tasks, agents, marks, shown, onViewThread, managerId });

  const [place, setPlace] = useState<DeckPlace>(DECK_START);
  const [trail, setTrail] = useState<DeckTrail<InboxAnyHolder, InboxRow>>(deckTrailStart);
  const [letGo, setLetGo] = useState<string | undefined>(undefined);

  const [openEarlier, setOpenEarlier] = useState<string | undefined>(undefined);

  const heldEarlier =
    tasks.shown && openEarlier !== undefined && openEarlier === trail.viewing
      ? openEarlier
      : undefined;

  if (letGo !== undefined && (place.key !== letGo || letGo === heldEarlier)) setLetGo(undefined);

  if (!tasks.shown && place.key !== undefined && letGo !== place.key) setLetGo(place.key);

  const holding = heldEarlier ?? (tasks.shown && place.key !== letGo ? place.key : undefined);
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

  const skipPast = (card: InboxDeckCard) => setDeck((held) => deckSkipped(held, card));

  const reviewSkipped = () => {
    setDeck(deckPassAgain(view));
    setPlace(DECK_START);
  };

  const finishOf = (card: InboxDeckCard): FocusFinish =>
    deckCardAsk(card) === undefined
      ? {
          label: FOCUS_WORDS.MARK_READ,
          icon: <MailOpenIcon />,
          asks: false,
          onAct: () => {
            setLetGo(card.key);
            readCard(card);
          },
        }
      : {
          label: FOCUS_WORDS.DISMISS_ASK,
          icon: <GLYPH.CLOSE />,
          asks: true,
          onAct: () => {
            setLetGo(card.key);
            finishCard(card, dismissedWords);
          },
        };

  const acting = earlier ?? current;

  const phone = phoneHead !== undefined;

  const sent: DeckSent | undefined =
    acting === undefined || !phone
      ? undefined
      : (answered) => {
          const settled = sendCard(acting, answered);

          if (settled !== undefined) setLetGo(acting.key);

          return settled;
        };

  const unhandled = acting !== undefined && remaining.some((card) => card.key === acting.key);
  const earlierKey = earlier?.key;
  const openNow = unhandled ? earlierKey : undefined;

  if (openEarlier !== openNow) {
    setOpenEarlier(openNow);

    if (openEarlier === earlierKey && forwardTo !== undefined) setTrail(forwardTo);
  }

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

  const finish = acting === undefined || !unhandled ? undefined : finishOf(acting);

  const look = phone ? CARD_STACK_LOOK.PHONE : CARD_STACK_LOOK.PAGE;
  const left = remaining.length - pass.skipped;
  const head = phoneHead === undefined ? wideHead : phoneHead({ left, back, finish });

  const laterDoors = { itemLaters: useItemLaters(), messageLaters: useMessageLaters() };
  const actingLater = acting === undefined ? undefined : deckCardLater(acting, laterDoors);

  const putLater =
    acting === undefined || actingLater === undefined || !unhandled
      ? undefined
      : () => {
          setLetGo(acting.key);
          laterDeckCard(acting, actingLater, setDeck);
        };

  useReadWhileShown(acting, shown, doors.acts);
  useFocusSteps({ back: shown ? back : undefined, forward: shown ? forward : undefined }, holds);
  useAppCommand(APP_COMMAND.RESOLVE, keyed(finish?.onAct), holds);
  useAppCommand(APP_COMMAND.REMIND_ME, keyed(putLater), holds);
  useAppCommand(
    APP_COMMAND.TOGGLE_READ,
    keyed(acting === undefined ? undefined : () => toggleEntryRead(acting, doors.acts)),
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

  const bareZero = useContext(BareInboxZeroContext) && remaining.length === 0;
  const caughtUp = !bareZero && (pass.ended || (remaining.length === 0 && pass.done > 0));

  if (acting === undefined && caughtUp && !failed) {
    return (
      <div ref={frame} className="flex min-h-0 flex-1 flex-col">
        {head}
        {keysSheet}

        <FocusCaughtUp
          pass={pass}
          back={back}
          onReview={reviewSkipped}
          onDone={onLeave}
          holdsKeys={() => shown && holds()}
          look={look}
        />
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
            alert
            action={{ label: FOCUS_WORDS.RETRY, icon: <GLYPH.RETRY />, onClick: onRetry }}
          />
        ) : null}
        {reading || pending || failed ? null : (
          <InboxZero view={INBOX_ZERO_VIEW.FOCUS} hadCards={hadCards} toFeed={toFeed} />
        )}
      </div>
    );
  }

  const shownAt = remaining.findIndex((card) => card.key === acting.key);

  const finishActs: readonly CardStackAct[] =
    finish === undefined
      ? []
      : [
          {
            label: finish.label,
            icon: phone ? undefined : finish.icon,
            keys: commandKeys(APP_COMMAND.RESOLVE),
            primary: !finish.asks,
            fling: CARD_FLING.ON,
            onAct: finish.onAct,
          },
        ];

  const laterActs: readonly CardStackAct[] =
    phone || putLater === undefined
      ? []
      : [
          {
            label: FOCUS_WORDS.LATER,
            icon: <GLYPH.TIME />,
            keys: commandKeys(APP_COMMAND.REMIND_ME),
            fling: CARD_FLING.ON,
            onAct: putLater,
          },
        ];

  const stackActs: readonly CardStackAct[] = [
    {
      label: FOCUS_WORDS.SKIP,
      icon: phone ? undefined : <GLYPH.CARRY_ON />,
      keys: commandKeys(APP_COMMAND.NEXT_INBOX_ITEM),
      fling: CARD_FLING.BACK,
      onAct: () => forward?.(),
    },
    ...(phone && takesReply(acting, whole)
      ? [
          {
            label: CATCH_UP_WORDS.SEND,
            primary: true,
            onAct: () => sendReplyIn(frame.current),
          },
        ]
      : finish?.asks === true
        ? [...laterActs, ...finishActs]
        : [...finishActs, ...laterActs]),
  ];

  return (
    <div ref={frame} className="flex min-h-0 flex-1 flex-col">
      {head}
      {keysSheet}

      <CardStack
        label={FOCUS_WORDS.STACK}
        cardKey={acting.key}
        place={deckPlace(remaining.length, shownAt)}
        previous={{ label: FOCUS_WORDS.PREVIOUS, onStep: back }}
        next={{ label: FOCUS_WORDS.NEXT, onStep: forward }}
        acts={stackActs}
        look={look}
        holdsKeys={() => shown && holds()}
      >
        <ReplayPrivate>
          <DeckSentContext value={sent}>
            <OptionKeysContext.Provider value={shown ? holds : undefined}>
              <CatchUpPicksContext value={phone}>
                <InboxFocusCard card={acting} whole={whole} doors={doors} />
              </CatchUpPicksContext>
            </OptionKeysContext.Provider>
          </DeckSentContext>
        </ReplayPrivate>
      </CardStack>
    </div>
  );
}
