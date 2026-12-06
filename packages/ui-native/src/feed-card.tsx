import { Button, Divider, HStack, List, Overlay, Spacer, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityHidden,
  accessibilityHint,
  accessibilityLabel,
  background,
  buttonStyle,
  fixedSize,
  foregroundStyle,
  frame,
  labelStyle,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  listStyle,
  onAppear,
  onDisappear,
  onGeometryChange,
  opacity,
  overlay,
  padding,
  refreshable,
  scrollContentBackground,
} from "@expo/ui/swift-ui/modifiers";
import { standsInView } from "@repo/features/feed-view-dwell";
import { earlierRepliesWords } from "@repo/features/inbox-feed-model";
import { CHAT_NEW_WORDS } from "@repo/features/manager-chat-view";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { TaskStatus } from "@repo/features/task-wire";
import { sinceHeard, sinceText } from "@repo/features/time-format";
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useWindowDimensions } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { AskNote } from "./ask-note.js";
import {
  Button as ActButton,
  BUTTON_LOOK,
  BUTTON_SIZE,
  CHIP_LOOK,
  CHIP_SIZE,
  type ListScopes,
  ScopeControl,
} from "./button.js";
import { font } from "./font.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { GlyphImage } from "./glyph-label.js";
import { PictureSetProvider } from "./held-menu.js";
import { holdsPlace, keepsFieldInView, stackScrollEdge } from "./interactions.js";
import { useRowSwipes } from "./list-row.js";
import { MARKDOWN_LOOK } from "./markdown.js";
import { AgentTile, FailedMark, TaskStatusMark } from "./marks.js";
import { MetaReasonText } from "./meta-reason.js";
import { NewAbovePill, useListNewAbove } from "./new-above.js";
import { useServiceReached } from "./offline-read-model.js";
import { type ChipAct, type ChipOption, OptionChips } from "./option-chips.js";
import { ProblemLine } from "./problem-line.js";
import { RecycledRow, useRecycledRow, useRecycledRowState } from "./recycled-row.js";
import { type MessageReminded, REMINDER_MARK_TONE, ReminderMark } from "./reminder-mark.js";
import { RunEnd, SectionHeadRow } from "./row-list.js";
import type { RowSwipe } from "./row-menu-model.js";
import { InsidePageScroll } from "./scroll.js";
import { Text } from "./text.js";
import {
  EventLine,
  MessageView,
  MessageWordsLookProvider,
  THREAD_WORDS_INSET,
  type ThreadDrawing,
  type ThreadMessage,
} from "./thread-page.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, LAYOUT_SIZE, MARK_SIZE, READING_WIDTH, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const PLACE_HINT = "Opens where the thread stands";

const EARLIER_HINT = "Opens the whole thread";

const CARD_GAP = SPACE.S4;

const FOOT_RADIUS = LAYOUT_SIZE.FEED_FOOT.RADIUS;

const FOOT_HEIGHT = LAYOUT_SIZE.FEED_FOOT.HEIGHT;

const _HEAD_ACT = [buttonStyle("borderless"), labelStyle("iconOnly")];

export interface FeedSwipes {
  readonly trailing: readonly RowSwipe[];
  readonly leading: readonly RowSwipe[];
}

const NO_SWIPES: FeedSwipes = { trailing: [], leading: [] };

const PLAIN_ROW = [
  listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
  listRowSeparator("hidden"),
  listRowBackground("clear"),
];

const FIRST_SCREEN_CARD_HEIGHT = 400;

interface OpeningVeil {
  frame: number | undefined;
  readonly appeared: Set<() => void>;
  readonly lifts: Set<() => void>;
}

interface ShownFeet {
  opening: boolean;
  frame: number | undefined;
  veil: OpeningVeil | undefined;
  readonly heights: Map<string, number>;
  readonly waiting: Set<() => void>;
}

interface FootPlace {
  readonly feet: ShownFeet;
  readonly first: boolean;
}

const FootPlaceContext = createContext<FootPlace | undefined>(undefined);

function boxNextFoot(feet: ShownFeet) {
  feet.frame = undefined;

  const [next] = feet.waiting;

  if (next === undefined) return;

  feet.waiting.delete(next);
  next();

  if (feet.waiting.size > 0) feet.frame = requestAnimationFrame(() => boxNextFoot(feet));
}

function waitToBoxFoot(feet: ShownFeet, box: () => void): () => void {
  feet.waiting.add(box);
  feet.frame ??= requestAnimationFrame(() => boxNextFoot(feet));

  return () => {
    feet.waiting.delete(box);
  };
}

function liftVeil(feet: ShownFeet) {
  const { veil } = feet;

  if (veil === undefined) return;

  feet.veil = undefined;

  for (const box of veil.appeared) box();

  for (const lift of veil.lifts) lift();
}

function liftVeilOnceDrawn(feet: ShownFeet) {
  const { veil } = feet;

  if (veil === undefined || veil.frame !== undefined) return;

  veil.frame = requestAnimationFrame(() => {
    veil.frame = requestAnimationFrame(() => liftVeil(feet));
  });
}

function boxWhenShown(feet: ShownFeet, box: () => void) {
  if (feet.veil === undefined) box();
  else feet.veil.appeared.add(box);
}

function veiledAtOpening(place: FootPlace | undefined): boolean {
  if (place === undefined) return false;

  return place.feet.opening && !place.first && place.feet.veil !== undefined;
}

function useFootPlaces(keys: readonly string[], drawn: boolean) {
  const { height: viewport } = useWindowDimensions();

  const [feet] = useState<ShownFeet>(() => ({
    opening: true,
    frame: undefined,
    veil: { frame: undefined, appeared: new Set(), lifts: new Set() },
    heights: new Map(),
    waiting: new Set(),
  }));

  const places = useMemo(
    () => ({ first: { feet, first: true }, later: { feet, first: false } }),
    [feet],
  );

  const firstKeys = useMemo(
    () => new Set(keys.slice(0, Math.ceil(viewport / FIRST_SCREEN_CARD_HEIGHT))),
    [keys, viewport],
  );

  useEffect(() => {
    if (drawn) feet.opening = false;
  }, [feet, drawn]);

  useEffect(
    () => () => {
      if (feet.frame !== undefined) cancelAnimationFrame(feet.frame);

      if (feet.veil?.frame !== undefined) cancelAnimationFrame(feet.veil.frame);

      feet.frame = undefined;

      if (feet.veil !== undefined) feet.veil.frame = undefined;
    },
    [feet],
  );

  return useCallback(
    (key: string): FootPlace => (firstKeys.has(key) ? places.first : places.later),
    [firstKeys, places],
  );
}

function FeedRow({
  swipes,
  children,
}: {
  readonly swipes: FeedSwipes;
  readonly children: ReactNode;
}) {
  const swiped = useRowSwipes(swipes.trailing, swipes.leading);
  const place = useContext(FootPlaceContext);
  const [veiled, lift] = useRecycledRowState(() => veiledAtOpening(place));

  useLayoutEffect(() => {
    const veil = place?.feet.veil;

    if (!veiled) return;

    if (veil === undefined) {
      lift(false);

      return;
    }

    const lifted = () => lift(false);

    veil.lifts.add(lifted);

    return () => {
      veil.lifts.delete(lifted);
    };
  }, [veiled, place, lift]);

  return (
    <HStack
      modifiers={[
        ...(swiped === undefined ? [] : [swiped]),
        ...(place?.feet.veil === undefined ? [] : [onAppear(() => liftVeilOnceDrawn(place.feet))]),
        ...(veiled ? [opacity(0)] : []),
        ...PLAIN_ROW,
        padding({ bottom: CARD_GAP }),
        frame({ maxWidth: READING_WIDTH, alignment: "leading" }),
        frame({ maxWidth: Number.POSITIVE_INFINITY }),
      ]}
    >
      {children}
    </HStack>
  );
}

export interface FeedReadFailure {
  readonly label: string;
  readonly act: string;
  readonly onPress: () => void;
}

function FeedFailedRow({ failure }: { readonly failure: FeedReadFailure }) {
  return (
    <HStack
      spacing={SPACE.S2}
      modifiers={[
        ...PLAIN_ROW,
        padding({ horizontal: SPACE.S4, bottom: CARD_GAP }),
        frame({ maxWidth: READING_WIDTH, alignment: "leading" }),
        frame({ maxWidth: Number.POSITIVE_INFINITY }),
      ]}
    >
      <ProblemLine text={failure.label} />
      <Spacer />
      <ActButton
        label={failure.act}
        look={BUTTON_LOOK.BORDERED}
        size={BUTTON_SIZE.SMALL}
        onPress={failure.onPress}
      />
    </HStack>
  );
}

export interface FeedListSection<Entry> {
  readonly key: string;
  readonly title?: string | undefined;
  readonly count?: number | undefined;
  readonly entries: readonly Entry[];
  readonly quiet?: string | undefined;
}

const FEED_ROW = {
  HEAD: "head",
  ENTRY: "entry",
} as const;

type FeedRowOf<Entry> =
  | {
      readonly kind: typeof FEED_ROW.HEAD;
      readonly key: string;
      readonly section: FeedListSection<Entry>;
    }
  | { readonly kind: typeof FEED_ROW.ENTRY; readonly key: string; readonly entry: Entry };

function feedRowKey<Entry>(row: FeedRowOf<Entry>): string {
  return row.key;
}

function feedRows<Entry>(
  sections: readonly FeedListSection<Entry>[],
  keyOf: (entry: Entry) => string,
): readonly FeedRowOf<Entry>[] {
  return sections.flatMap((section) => [
    ...(section.title === undefined
      ? []
      : [{ kind: FEED_ROW.HEAD, key: section.key, section } as const]),
    ...section.entries.map(
      (entry) => ({ kind: FEED_ROW.ENTRY, key: keyOf(entry), entry }) as const,
    ),
  ]);
}

function FeedSectionHead<Entry>({ section }: { readonly section: FeedListSection<Entry> }) {
  const colors = useColors();
  const quiet = section.entries.length === 0 ? section.quiet : undefined;

  return (
    <SectionHeadRow title={section.title ?? ""} count={section.count}>
      {quiet === undefined ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            foregroundStyle(colors.TEXT_MUTED),
            padding({ horizontal: SPACE.S4, bottom: CARD_GAP }),
            frame({ maxWidth: READING_WIDTH, alignment: "leading" }),
          ]}
        >
          {quiet}
        </Text>
      )}
    </SectionHeadRow>
  );
}

export function FeedList<Entry>({
  sections,
  keyOf,
  card,
  swipesOf,
  onRefresh,
  empty,
  narrowing,
  scopes,
  lead,
  leadShown,
  failure,
  onAtEnd,
}: {
  readonly sections: readonly FeedListSection<Entry>[];
  readonly lead?: ReactNode | undefined;
  readonly leadShown?: boolean | undefined;
  readonly failure?: FeedReadFailure | undefined;
  readonly narrowing?: boolean | undefined;
  readonly scopes?: ListScopes | undefined;
  readonly keyOf: (entry: Entry) => string;
  readonly card: (entry: Entry) => ReactElement;
  readonly swipesOf?: ((entry: Entry) => FeedSwipes) | undefined;
  readonly onRefresh?: (() => Promise<void>) | undefined;
  readonly empty?: ReactNode | undefined;
  readonly onAtEnd?: ((atEnd: boolean) => void) | undefined;
}) {
  const colors = useColors();
  const rows = useMemo(() => feedRows(sections, keyOf), [sections, keyOf]);
  const rowKeys = useMemo(() => rows.map(feedRowKey), [rows]);

  const keys = useMemo(
    () => rows.flatMap((row) => (row.kind === FEED_ROW.ENTRY ? [row.key] : [])),
    [rows],
  );

  const lastKey = keys.at(-1);
  const narrowed = useMemo(() => [narrowing === true], [narrowing]);
  const landed = useListNewAbove(keys, narrowed, undefined);
  const shown = empty === undefined || empty === null;
  const placeOf = useFootPlaces(keys, shown && keys.length > 0);
  const reached = useServiceReached();
  const failed = reached ? failure : undefined;

  const draw = useCallback(
    ({ item: row }: { readonly item: FeedRowOf<Entry> }) => {
      if (row.kind === FEED_ROW.HEAD) {
        return (
          <RecycledRow value={row.key}>
            <FeedSectionHead section={row.section} />
          </RecycledRow>
        );
      }

      const { key, entry } = row;
      const drawn = <FeedRow swipes={swipesOf?.(entry) ?? NO_SWIPES}>{card(entry)}</FeedRow>;

      return (
        <FootPlaceContext value={placeOf(key)}>
          <RecycledRow value={key}>
            {onAtEnd !== undefined && key === lastKey ? (
              <RunEnd key={key} onAtEnd={onAtEnd}>
                {drawn}
              </RunEnd>
            ) : (
              drawn
            )}
          </RecycledRow>
        </FootPlaceContext>
      );
    },
    [card, swipesOf, onAtEnd, lastKey, placeOf],
  );

  return (
    <PictureSetProvider>
      <Overlay alignment="top">
        <List
          key={landed.drawn}
          modifiers={[
            listStyle("plain"),
            scrollContentBackground("hidden"),
            background(colors.GROUND),
            stackScrollEdge({ inline: true }),
            holdsPlace(
              shown
                ? {
                    keys: rowKeys,
                    lead:
                      (scopes === undefined ? 0 : 1) +
                      (leadShown === true ? 1 : 0) +
                      (failed === undefined ? 0 : 1),
                  }
                : undefined,
            ),
            keepsFieldInView(),
            landed.scroll,
            ...(onRefresh === undefined ? [] : [refreshable(onRefresh)]),
          ]}
        >
          {lead === undefined ? null : lead}
          {scopes === undefined ? null : (
            <HStack modifiers={[...PLAIN_ROW, padding({ bottom: CARD_GAP })]}>
              <ScopeControl {...scopes} />
            </HStack>
          )}
          {failed === undefined ? null : <FeedFailedRow failure={failed} />}
          {!shown ? (
            <HStack modifiers={PLAIN_ROW}>
              {onAtEnd === undefined ? (
                <InsidePageScroll>{empty}</InsidePageScroll>
              ) : (
                <RunEnd onAtEnd={onAtEnd}>
                  <InsidePageScroll>{empty}</InsidePageScroll>
                </RunEnd>
              )}
            </HStack>
          ) : (
            <List.ForEach data={rows} keyExtractor={feedRowKey}>
              {draw}
            </List.ForEach>
          )}
          <Spacer modifiers={[frame({ height: SPACE.S5 }), ...PLAIN_ROW, accessibilityHidden()]} />
        </List>
        <Overlay.Content>
          <NewAbovePill count={landed.count} onShow={landed.onShow} />
        </Overlay.Content>
      </Overlay>
    </PictureSetProvider>
  );
}

export type FeedPlaceMark =
  | { readonly status: TaskStatus }
  | {
      readonly status?: undefined;
      readonly face?: ManagerFaceValue | undefined;
      readonly harness?: ModelProvider | undefined;
    };

function PlaceMark({ mark }: { readonly mark: FeedPlaceMark }) {
  const size = useScaledSize(MARK_SIZE.GLYPH);

  if (mark.status !== undefined) return <TaskStatusMark status={mark.status} />;

  return <AgentTile face={mark.face} harness={mark.harness} size={size} />;
}

function FeedHead({
  place,
  mark,
  onOpenPlace,
  unread,
  need,
  reminder,
}: {
  readonly place: string;
  readonly mark?: FeedPlaceMark | undefined;
  readonly onOpenPlace: () => void;
  readonly unread: boolean;
  readonly need?: string | undefined;
  readonly reminder?: MessageReminded | undefined;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();

  return (
    <VStack alignment="leading" spacing={0}>
      <Divider modifiers={[foregroundStyle(colors.CHIP_EDGE)]} />
      <HStack
        spacing={SPACE.S2}
        modifiers={[
          padding({ horizontal: SPACE.S4, vertical: SPACE.S2 }),
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        ]}
      >
        <Button
          onPress={onOpenPlace}
          modifiers={[
            buttonStyle("plain"),
            accessibilityElement("combine"),
            accessibilityAddTraits(["isLink"]),
            accessibilityHint(PLACE_HINT),
          ]}
        >
          <HStack spacing={GLYPH_GAP.COMPACT}>
            {mark === undefined ? null : <PlaceMark mark={mark} />}
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE, weight: unread ? "semibold" : "regular" }),
                foregroundStyle(colors.TEXT),
                lineLimit(large ? 3 : 1),
              ]}
            >
              {place}
            </Text>
          </HStack>
        </Button>
        {reminder === undefined ? null : (
          <HStack spacing={GLYPH_GAP.COMPACT}>
            <Text
              modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}
            >
              ·
            </Text>
            <ReminderMark
              at={reminder.at}
              tone={REMINDER_MARK_TONE.ATTENTION}
              onRemove={reminder.onRemove}
            />
          </HStack>
        )}
        {need === undefined || reminder !== undefined ? null : (
          <MetaReasonText reason={{ words: need, needsReader: true }} />
        )}
        <Spacer />
      </HStack>
    </VStack>
  );
}

function WordsLine({ children }: { readonly children: ReactNode }) {
  return (
    <HStack modifiers={[padding({ leading: THREAD_WORDS_INSET, trailing: SPACE.S4 })]}>
      {children}
      <Spacer />
    </HStack>
  );
}

function NewRule() {
  const colors = useColors();

  return (
    <HStack
      spacing={SPACE.S2}
      modifiers={[
        padding({ horizontal: SPACE.S4 }),
        accessibilityElement("ignore"),
        accessibilityLabel(CHAT_NEW_WORDS),
      ]}
    >
      <VStack>
        <Divider modifiers={[overlay({ color: colors.ACCENT })]} />
      </VStack>
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.TIME, weight: "semibold" }),
          foregroundStyle(colors.ACCENT_TEXT),
        ]}
      >
        {CHAT_NEW_WORDS}
      </Text>
    </HStack>
  );
}

export type FeedCardThread = {
  readonly root: ThreadMessage | undefined;
  readonly earlier: number | undefined;
  readonly replies: readonly ThreadMessage[];
  readonly newAt: number | undefined;
};

export function FeedCard({
  place,
  mark,
  onOpenPlace,
  unread,
  need,
  reminder,
  thread,
  onOpenThread,
  foot,
  onInView,
  drawing,
}: {
  readonly place: string;
  readonly mark?: FeedPlaceMark | undefined;
  readonly onOpenPlace: () => void;
  readonly unread: boolean;
  readonly need?: string | undefined;
  readonly reminder?: MessageReminded | undefined;
  readonly thread: FeedCardThread;
  readonly onOpenThread: () => void;
  readonly foot?: ((shown: boolean) => ReactNode) | undefined;
  readonly onInView?: ((inView: boolean) => void) | undefined;
  readonly drawing: ThreadDrawing;
}) {
  const colors = useColors();
  const { root, earlier, replies, newAt } = thread;
  const viewed = useInViewModifiers(onInView);
  const row = useRecycledRow();

  const body = [frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })];

  return (
    <VStack alignment="leading" spacing={0} modifiers={viewed}>
      <FeedHead
        place={place}
        mark={mark}
        onOpenPlace={onOpenPlace}
        unread={unread}
        need={need}
        reminder={reminder}
      />
      <MessageWordsLookProvider look={MARKDOWN_LOOK.FEED}>
        <VStack alignment="leading" spacing={SPACE.S2} modifiers={body}>
          {root === undefined ? null : <MessageView message={root} head {...drawing} />}
          {(root?.after ?? []).map((event) => (
            <EventLine key={event.key} event={event} />
          ))}
          {earlier === 0 ? null : (
            <WordsLine>
              <Button
                onPress={onOpenThread}
                modifiers={[
                  buttonStyle("plain"),
                  accessibilityAddTraits(["isLink"]),
                  accessibilityHint(EARLIER_HINT),
                ]}
              >
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.TIME, weight: "semibold" }),
                    foregroundStyle(colors.TEXT_MUTED),
                  ]}
                >
                  {earlierRepliesWords(earlier)}
                </Text>
              </Button>
            </WordsLine>
          )}
          {replies.map((reply, at) => (
            <VStack key={reply.id} alignment="leading" spacing={SPACE.S2}>
              {at === newAt ? <NewRule /> : null}
              <MessageView message={reply} head {...drawing} />
              {(reply.after ?? []).map((event) => (
                <EventLine key={event.key} event={event} />
              ))}
            </VStack>
          ))}
          {foot === undefined ? null : <CardFoot key={row} foot={foot} />}
        </VStack>
      </MessageWordsLookProvider>
    </VStack>
  );
}

function useInViewModifiers(onInView: ((inView: boolean) => void) | undefined) {
  const { height: viewport } = useWindowDimensions();
  const row = useRecycledRow();
  const [inView, setInView] = useRecycledRowState<boolean | undefined>(undefined);
  const heard = useRef(onInView);
  const watched = onInView !== undefined;

  useLayoutEffect(() => {
    heard.current = onInView;
  });

  const told = useRef(false);

  useEffect(() => {
    if (inView === undefined) return;
    told.current = inView;
    heard.current?.(inView);
  }, [inView]);

  useEffect(() => {
    const drawn = heard.current;

    return () => {
      if (told.current) drawn?.(false);
      told.current = false;
    };
  }, [row]);

  return useMemo(
    () =>
      watched
        ? [
            onGeometryChange(({ y, height }) => setInView(standsInView(y, height, viewport))),
            onDisappear(() => setInView(false)),
          ]
        : [],
    [watched, viewport],
  );
}

function CardFoot({ foot }: { readonly foot: (shown: boolean) => ReactNode }) {
  const place = useContext(FootPlaceContext);
  const row = useRecycledRow();
  const [boxed, box] = useState(() => place === undefined || (place.feet.opening && place.first));
  const [held] = useState(() => (row === undefined ? undefined : place?.feet.heights.get(row)));

  useEffect(() => {
    if (boxed || place === undefined) return;

    return waitToBoxFoot(place.feet, () => box(true));
  }, [boxed, place]);

  const modifiers = useMemo(() => {
    const feet = place?.feet;

    return [
      padding({ leading: THREAD_WORDS_INSET, trailing: SPACE.S4 }),
      ...(boxed || held === undefined ? [] : [frame({ height: held, alignment: "top" })]),
      ...(boxed && feet !== undefined && row !== undefined
        ? [onGeometryChange(({ height }) => feet.heights.set(row, height))]
        : []),
      ...(boxed || feet === undefined ? [] : [onAppear(() => boxWhenShown(feet, () => box(true)))]),
    ];
  }, [boxed, held, place, row]);

  return <HStack modifiers={modifiers}>{foot(boxed)}</HStack>;
}

export function FeedReplyPress({
  words,
  glyph = GLYPH.REPLY,
  asks = false,
  act,
  onPress,
}: {
  readonly words: string;
  readonly glyph?: Glyph | undefined;
  readonly asks?: boolean | undefined;
  readonly act?: string | undefined;
  readonly onPress: () => void;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();

  return (
    <Button
      onPress={onPress}
      modifiers={[
        buttonStyle("plain"),
        frame({ maxWidth: Number.POSITIVE_INFINITY, minHeight: FOOT_HEIGHT, alignment: "leading" }),
        background(
          colors.WELL,
          SwiftModifiers.shapes.roundedRectangle({ cornerRadius: FOOT_RADIUS }),
        ),
        accessibilityLabel(act === undefined ? words : `${words}, ${act}`),
      ]}
    >
      <HStack spacing={GLYPH_GAP.COMPACT} modifiers={[padding({ horizontal: SPACE.S3 })]}>
        <GlyphImage
          glyph={glyph}
          textStyle={TYPE_ROLE.ROW_LINE}
          color={asks ? colors.ACCENT : colors.TEXT_MUTED}
        />
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            foregroundStyle(asks ? colors.TEXT : colors.TEXT_MUTED),
            lineLimit(large ? 3 : 1),
          ]}
        >
          {words}
        </Text>
        <Spacer />
        {act === undefined ? null : (
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(colors.TEXT_MUTED),
              lineLimit(1),
              fixedSize(),
            ]}
          >
            {act}
          </Text>
        )}
      </HStack>
    </Button>
  );
}

export function FeedAskFoot({
  words,
  glyph,
  act,
  options,
  send,
  note,
  onOpen,
}: {
  readonly words: string;
  readonly glyph: Glyph;
  readonly act: string;
  readonly options: readonly ChipOption[];
  readonly send?: ChipAct | undefined;
  readonly note: string | undefined;
  readonly onOpen: () => void;
}) {
  const press = <FeedReplyPress words={words} glyph={glyph} asks act={act} onPress={onOpen} />;

  const more =
    send === undefined ? { label: act, onPress: onOpen } : { ...send, look: CHIP_LOOK.SEND };

  return (
    <VStack alignment="leading" spacing={SPACE.S2}>
      {options.length === 0 ? (
        press
      ) : (
        <OptionChips options={options} more={more} fallback={press} size={CHIP_SIZE.SMALL} />
      )}
      {note === undefined ? null : <AskNote words={note} />}
    </VStack>
  );
}

export function FeedNotice({
  place,
  mark,
  onOpenPlace,
  words,
  at,
  now,
  onOpen,
  onInView,
}: {
  readonly place: string;
  readonly mark?: FeedPlaceMark | undefined;
  readonly onOpenPlace: () => void;
  readonly words: string;
  readonly at: number;
  readonly now?: number | undefined;
  readonly onOpen: () => void;
  readonly onInView?: ((inView: boolean) => void) | undefined;
}) {
  const colors = useColors();
  const moment = now ?? Date.now();
  const viewed = useInViewModifiers(onInView);

  return (
    <VStack alignment="leading" spacing={SPACE.S2} modifiers={viewed}>
      <FeedHead place={place} mark={mark} onOpenPlace={onOpenPlace} unread={false} />
      <Button
        onPress={onOpen}
        modifiers={[
          buttonStyle("plain"),
          accessibilityLabel(`${words}, ${sinceHeard(at, moment)}`),
        ]}
      >
        <HStack
          spacing={GLYPH_GAP.COMPACT}
          modifiers={[padding({ horizontal: SPACE.S4 }), frame({ minHeight: MARK_SIZE.WRITER })]}
        >
          <FailedMark />
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(colors.TEXT),
              lineLimit(2),
            ]}
          >
            {words}
          </Text>
          <Spacer />
          <Text
            modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}
          >
            {sinceText(at, moment)}
          </Text>
        </HStack>
      </Button>
    </VStack>
  );
}
