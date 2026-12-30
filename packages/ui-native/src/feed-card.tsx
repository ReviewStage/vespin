import { Button, Divider, HStack, List, Overlay, Spacer, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityHidden,
  accessibilityHint,
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityValue,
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
  padding,
  refreshable,
  scrollContentBackground,
  scrollDismissesKeyboard,
} from "@expo/ui/swift-ui/modifiers";
import { standsInView } from "@repo/features/feed-view-dwell";
import { INBOX_FEED_WORDS } from "@repo/features/inbox-feed-model";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import { plainWords } from "@repo/features/plain-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { sinceHeard } from "@repo/features/time-format";
import { countWords } from "@repo/features/words";
import {
  createContext,
  Fragment,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useWindowDimensions } from "react-native";
import { useAccessibilitySize, useScaledSize, useVoiceOver } from "./accessibility.js";
import { AskNote } from "./ask-note.js";
import { agentTitleMark } from "./bar-title-model.js";
import {
  Button as ActButton,
  BUTTON_LOOK,
  BUTTON_SIZE,
  CHIP_LOOK,
  CHIP_SIZE,
  type ListScopes,
} from "./button.js";
import {
  EarlierRepliesRow,
  type FeedCardEarlier,
  hasEarlierReplies,
} from "./earlier-replies-row.js";
import {
  FEED_FOOT,
  feedCardMessageHasMedia,
  feedCardMessageWords,
  feedFootOf,
  feedRowsDrawn,
} from "./feed-card-model.js";
import { type FieldRow, FieldRowContext } from "./field-row.js";
import { font } from "./font.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { GlyphImage } from "./glyph-label.js";
import { PictureOriginProvider, PictureSetProvider } from "./held-menu.js";
import { HostedRoom, HostedViews } from "./hosted-views.js";
import { holdsPlace, keepsFieldInView, softTopEdge, stackScrollEdge } from "./interactions.js";
import { useRowInset } from "./layout-margin.js";
import { RowTime, useRowSwipes } from "./list-row.js";
import { AgentTile, FailedMark, PrivateMark, TaskStatusMark, UnreadDot } from "./marks.js";
import { useAgeWhile } from "./minute.js";
import {
  ALWAYS_RESTING,
  type ListNarrowing,
  type ListNewAbove,
  type ListRest,
  NewAbovePill,
  sameNarrowing,
  useListNewAbove,
} from "./new-above.js";
import { useServiceReached } from "./offline-read-model.js";
import { type ChipAct, type ChipOption, OptionChips } from "./option-chips.js";
import { ProblemLine } from "./problem-line.js";
import { RecycledRow, useRecycledRow, useRecycledRowState } from "./recycled-row.js";
import { type MessageReminded, REMINDER_MARK_TONE, ReminderMark } from "./reminder-mark.js";
import { RunEnd, ScopeRow, type SectionFold, SectionHeadRow } from "./row-list.js";
import type { RowSwipe } from "./row-menu-model.js";
import { InsidePageScroll } from "./scroll.js";
import { Text } from "./text.js";
import {
  HostedMessageAnswer,
  MessageBody,
  type ThreadDrawing,
  type ThreadMedia,
  type ThreadMessage,
  WriterHead,
  WriterSeat,
} from "./thread-page.js";
import { useColors } from "./tokens/colors.js";
import {
  CARD_SIZE,
  GLYPH_GAP,
  LAYOUT_MARGIN,
  LAYOUT_SIZE,
  MARK_SIZE,
  READING_WIDTH,
  ROW_INSET,
  SPACE,
  SPACE_OFF_GRID,
} from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const EARLIER_HINT = "Opens the whole thread";

const CONTEXT_PART = "·";

const UNREAD_WORDS = "Unread";

const MEDIA_NOUN = { one: "file", many: "files" } as const;

const MEDIA_SENT = "Sent";

const TITLE_LINES = { ACCESSIBILITY: 3 } as const;

const CONTEXT_LINES = { ACCESSIBILITY: 3 } as const;

const PREVIEW_LINES = { STANDARD: 2, ACCESSIBILITY: 5 } as const;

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

interface HeldFeet {
  readonly seen: Set<string>;
  readonly heights: Map<string, Map<number, number>>;
}

const HELD_FEET: HeldFeet = { seen: new Set(), heights: new Map() };

function footSeen(row: string | undefined): boolean {
  return row !== undefined && HELD_FEET.seen.has(row);
}

function seeFoot(row: string | undefined) {
  if (row !== undefined) HELD_FEET.seen.add(row);
}

function footWidthKey(width: number): number {
  return Math.round(width);
}

function heldFootHeight(row: string | undefined, width: number): number | undefined {
  if (row === undefined) return undefined;

  return HELD_FEET.heights.get(row)?.get(footWidthKey(width));
}

function holdFootHeight(row: string, width: number, height: number) {
  const widths = HELD_FEET.heights.get(row) ?? new Map<number, number>();
  widths.set(footWidthKey(width), height);
  HELD_FEET.heights.set(row, widths);
}

interface OpeningVeil {
  frame: number | undefined;
  readonly appeared: Set<() => void>;
  readonly lifts: Set<() => void>;
}

interface ShownFeet {
  opening: boolean;
  frame: number | undefined;
  veil: OpeningVeil | undefined;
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

function boxedAtMount(place: FootPlace | undefined, row: string | undefined, width: number) {
  if (place?.feet.opening === true && place.first) return true;

  return footSeen(row) && (place === undefined || heldFootHeight(row, width) === undefined);
}

function useFootPlaces(keys: readonly string[], drawn: boolean) {
  const { height: viewport } = useWindowDimensions();

  const [feet] = useState<ShownFeet>(() => ({
    opening: true,
    frame: undefined,
    veil: { frame: undefined, appeared: new Set(), lifts: new Set() },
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
        ...(place === undefined ? [] : [onAppear(() => liftVeilOnceDrawn(place.feet))]),
        opacity(veiled ? 0 : 1),
        ...PLAIN_ROW,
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

export interface FeedCatchUp {
  readonly label: string;
  readonly onPress: () => void;
}

function FeedCatchUpRow({ catchUp }: { readonly catchUp: FeedCatchUp }) {
  const colors = useColors();

  return (
    <HStack
      modifiers={[
        ...PLAIN_ROW,
        padding({ horizontal: SPACE.S4, bottom: SPACE.S3 }),
        frame({ maxWidth: READING_WIDTH, alignment: "leading" }),
        frame({ maxWidth: Number.POSITIVE_INFINITY }),
      ]}
    >
      <Button
        onPress={catchUp.onPress}
        modifiers={[
          buttonStyle("plain"),
          frame({ maxWidth: Number.POSITIVE_INFINITY }),
          accessibilityIdentifier("activity-catch-up"),
          accessibilityLabel(catchUp.label),
        ]}
      >
        <HStack
          spacing={SPACE.S2}
          modifiers={[
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            padding({ horizontal: CARD_SIZE.PADDING, vertical: SPACE.S3 }),
            background(
              colors.ACCENT_WASH,
              SwiftModifiers.shapes.roundedRectangle({ cornerRadius: CARD_SIZE.RADIUS }),
            ),
            SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
          ]}
        >
          <GlyphImage glyph={GLYPH.CATCH_UP} color={colors.ACCENT_TEXT} />
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "semibold" }),
              foregroundStyle(colors.ACCENT_TEXT),
            ]}
          >
            {catchUp.label}
          </Text>
          <Spacer />
          <GlyphImage glyph={GLYPH.DISCLOSURE} color={colors.ACCENT_TEXT} />
        </HStack>
      </Button>
    </HStack>
  );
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
  readonly fold?: SectionFold | undefined;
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

function entryKeys<Entry>(rows: readonly FeedRowOf<Entry>[]): readonly string[] {
  return rows.flatMap((row) => (row.kind === FEED_ROW.ENTRY ? [row.key] : []));
}

function feedRows<Entry>(
  sections: readonly FeedListSection<Entry>[],
  keyOf: (entry: Entry) => string,
): readonly FeedRowOf<Entry>[] {
  return sections.flatMap((section) => [
    ...(section.title === undefined
      ? []
      : [{ kind: FEED_ROW.HEAD, key: section.key, section } as const]),
    ...(section.fold?.folded === true ? [] : section.entries).map(
      (entry) => ({ kind: FEED_ROW.ENTRY, key: keyOf(entry), entry }) as const,
    ),
  ]);
}

interface HeldField {
  readonly key: string;
  readonly scope: string | undefined;
}

const NOT_AT_END = () => undefined;

const FeedRest = createContext<ListRest>(ALWAYS_RESTING);

function heldAfter(
  was: HeldField | undefined,
  held: HeldField,
  holds: boolean,
): HeldField | undefined {
  if (holds) return was?.key === held.key ? was : held;

  return was?.key === held.key ? undefined : was;
}

function useFeedRowsDrawn<Row extends { readonly key: string }>(
  latest: readonly Row[],
  narrowing: ListNarrowing,
  { motion, drawn: shown }: Pick<ListNewAbove, "motion" | "drawn">,
  holding: string | undefined,
): readonly Row[] {
  const moving = useSyncExternalStore(motion.onMove, motion.moving);

  const [held, setHeld] = useState({ rows: latest, latest, moving, narrowing, shown, holding });

  if (
    held.latest === latest &&
    held.moving === moving &&
    held.narrowing === narrowing &&
    held.shown === shown &&
    held.holding === holding
  ) {
    return held.rows;
  }

  const rows = feedRowsDrawn({
    drawn: held.rows,
    latest,
    moving,
    released: held.shown !== shown || !sameNarrowing(held.narrowing, narrowing),
    holding,
  });

  setHeld({ rows, latest, moving, narrowing, shown, holding });

  return rows;
}

function FeedSectionHead<Entry>({ section }: { readonly section: FeedListSection<Entry> }) {
  const colors = useColors();
  const quiet = section.entries.length === 0 ? section.quiet : undefined;

  return (
    <SectionHeadRow title={section.title ?? ""} count={section.count} fold={section.fold}>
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
  catchUp,
  failure,
  onAtEnd,
  scope,
  scopes,
  order,
  notice,
  testId,
}: {
  readonly sections: readonly FeedListSection<Entry>[];
  readonly scopes?: ListScopes | undefined;
  readonly order?: ListScopes | undefined;
  readonly notice?: ReactNode | undefined;
  readonly catchUp?: FeedCatchUp | undefined;
  readonly failure?: FeedReadFailure | undefined;
  readonly keyOf: (entry: Entry) => string;
  readonly card: (entry: Entry) => ReactElement;
  readonly swipesOf?: ((entry: Entry) => FeedSwipes) | undefined;
  readonly onRefresh?: (() => Promise<void>) | undefined;
  readonly empty?: ReactNode | undefined;
  readonly onAtEnd?: ((atEnd: boolean) => void) | undefined;
  readonly scope?: string | undefined;
  readonly testId?: string | undefined;
}) {
  const colors = useColors();
  const listed = useMemo(() => feedRows(sections, keyOf), [sections, keyOf]);
  const [holding, setHolding] = useState<HeldField | undefined>(undefined);
  const lettingGo = holding !== undefined && holding.scope !== scope ? holding.key : undefined;

  const fieldRows = useMemo(() => {
    const held = new Map<string, FieldRow>();

    return {
      held,
      of: (key: string): FieldRow => {
        const kept = held.get(key);

        if (kept !== undefined) return kept;

        const row = {
          heard: (focused: boolean) => setHolding((was) => heldAfter(was, { key, scope }, focused)),
          letGo: key === lettingGo,
        };

        held.set(key, row);

        return row;
      },
    };
  }, [scope, lettingGo]);

  const entryRows = useMemo(() => {
    const held = new Map<string, { readonly entry: Entry; readonly drawn: ReactElement }>();

    return {
      held,
      of: (key: string, entry: Entry): ReactElement => {
        const kept = held.get(key);

        if (kept?.entry === entry) return kept.drawn;

        const drawn = <FeedRow swipes={swipesOf?.(entry) ?? NO_SWIPES}>{card(entry)}</FeedRow>;
        held.set(key, { entry, drawn });

        return drawn;
      },
    };
  }, [card, swipesOf]);

  const fieldRowOf = fieldRows.of;
  const entryRowOf = entryRows.of;

  const listedKeys = useMemo(() => entryKeys(listed), [listed]);

  const chosenScope = scopes?.scopes.find((each) => each.selected)?.label;
  const chosenOrder = order?.scopes.find((each) => each.selected)?.label;

  const folds: ListNarrowing = useMemo(
    () => [chosenScope, chosenOrder, ...sections.map((section) => section.fold?.folded)],
    [chosenScope, chosenOrder, sections],
  );

  const landed = useListNewAbove(listedKeys, folds, undefined);
  const drawnRows = useFeedRowsDrawn(listed, folds, landed, holding?.key);
  const holds = holding !== undefined && drawnRows.some((row) => row.key === holding.key);
  const keys = useMemo(() => entryKeys(drawnRows), [drawnRows]);
  const rowKeys = useMemo(() => drawnRows.map(feedRowKey), [drawnRows]);

  useEffect(() => {
    const drawnKeys = new Set(rowKeys);

    for (const held of [fieldRows.held, entryRows.held]) {
      for (const key of held.keys()) if (!drawnKeys.has(key)) held.delete(key);
    }
  }, [rowKeys, fieldRows, entryRows]);

  const lastKey = rowKeys.at(-1);
  const shown = empty === undefined || empty === null || holds;
  const placeOf = useFootPlaces(keys, shown && keys.length > 0);
  const reached = useServiceReached();
  const failed = reached ? failure : undefined;

  const draw = useCallback(
    ({ item: row }: { readonly item: FeedRowOf<Entry> }) => {
      if (row.kind === FEED_ROW.HEAD) {
        const head = <FeedSectionHead section={row.section} />;

        return (
          <RecycledRow value={row.key}>
            {onAtEnd === undefined || row.key !== lastKey ? (
              head
            ) : (
              <RunEnd key={row.key} onAtEnd={onAtEnd}>
                {head}
              </RunEnd>
            )}
          </RecycledRow>
        );
      }

      const { key, entry } = row;
      const drawn = entryRowOf(key, entry);

      return (
        <FootPlaceContext value={placeOf(key)}>
          <RecycledRow value={key}>
            <FieldRowContext value={fieldRowOf(key)}>
              {onAtEnd === undefined ? (
                drawn
              ) : (
                <RunEnd key={key} onAtEnd={key === lastKey ? onAtEnd : NOT_AT_END}>
                  {drawn}
                </RunEnd>
              )}
            </FieldRowContext>
          </RecycledRow>
        </FootPlaceContext>
      );
    },
    [entryRowOf, onAtEnd, lastKey, fieldRowOf, placeOf],
  );

  return (
    <PictureSetProvider>
      <FeedRest value={landed.rest}>
        <Overlay alignment="top">
          <List
            key={landed.drawn}
            modifiers={[
              listStyle("plain"),
              scrollContentBackground("hidden"),
              background(colors.GROUND),
              scrollDismissesKeyboard("interactively"),
              stackScrollEdge({ inline: true }),
              softTopEdge(),
              holdsPlace(
                shown
                  ? {
                      keys: rowKeys,
                      lead:
                        (scopes === undefined ? 0 : 1) +
                        (order === undefined ? 0 : 1) +
                        (notice === undefined ? 0 : 1) +
                        (catchUp === undefined ? 0 : 1) +
                        (failed === undefined ? 0 : 1),
                    }
                  : undefined,
              ),
              keepsFieldInView(),
              landed.scroll,
              ...(onRefresh === undefined ? [] : [refreshable(onRefresh)]),
              ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
            ]}
          >
            {scopes === undefined ? null : <ScopeRow scopes={scopes} />}
            {order === undefined ? null : <ScopeRow scopes={order} />}
            {notice === undefined ? null : <FeedRow swipes={NO_SWIPES}>{notice}</FeedRow>}
            {catchUp === undefined ? null : <FeedCatchUpRow catchUp={catchUp} />}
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
              <List.ForEach data={drawnRows} keyExtractor={feedRowKey}>
                {draw}
              </List.ForEach>
            )}
            <Spacer
              modifiers={[frame({ height: SPACE.S5 }), ...PLAIN_ROW, accessibilityHidden()]}
            />
          </List>
          <Overlay.Content>
            <NewAbovePill count={landed.count} onShow={landed.onShow} />
          </Overlay.Content>
        </Overlay>
      </FeedRest>
    </PictureSetProvider>
  );
}

export type FeedPlaceMark =
  | { readonly status: TaskStatus }
  | {
      readonly status?: undefined;
      readonly face?: ManagerFaceValue | undefined;
      readonly harness?: ModelProvider | undefined;
      readonly lock?: string | undefined;
    };

function placeLock(mark: FeedPlaceMark | undefined): string | undefined {
  return mark === undefined || mark.status !== undefined ? undefined : mark.lock;
}

function PlaceMark({ mark }: { readonly mark: FeedPlaceMark }) {
  const size = useScaledSize(MARK_SIZE.GLYPH);

  if (mark.status !== undefined) return <TaskStatusMark status={mark.status} />;

  return <AgentTile face={mark.face} harness={mark.harness} size={size} />;
}

function FeedContext({
  place,
  mark,
  need,
  failed,
  settled,
}: {
  readonly place?: string | undefined;
  readonly mark?: FeedPlaceMark | undefined;
  readonly need?: string | undefined;
  readonly failed?: string | undefined;
  readonly settled?: string | undefined;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const muted = [font({ textStyle: TYPE_ROLE.INBOX_CONTEXT }), foregroundStyle(colors.TEXT_MUTED)];
  const said = failed ?? need;
  const lead = said ?? settled;

  return (
    <HStack spacing={GLYPH_GAP.REGULAR}>
      {failed === undefined ? null : <FailedMark />}
      {said === undefined ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.INBOX_CONTEXT, weight: "semibold" }),
            foregroundStyle(failed === undefined ? colors.ACCENT_TEXT : colors.TEXT),
            lineLimit(1),
            fixedSize(),
          ]}
        >
          {said}
        </Text>
      )}
      {said !== undefined || settled === undefined ? null : (
        <Text modifiers={[...muted, lineLimit(1), fixedSize()]}>{settled}</Text>
      )}
      {place === undefined ? null : (
        <HStack spacing={GLYPH_GAP.REGULAR}>
          {lead === undefined ? null : (
            <Text modifiers={[...muted, accessibilityHidden()]}>{CONTEXT_PART}</Text>
          )}
          {mark === undefined ? null : <PlaceMark mark={mark} />}
          <Text modifiers={[...muted, lineLimit(large ? CONTEXT_LINES.ACCESSIBILITY : 1)]}>
            {place}
          </Text>
          {placeLock(mark) === undefined ? null : <PrivateMark />}
        </HStack>
      )}
    </HStack>
  );
}

function FeedSummary({
  face,
  title,
  at,
  unread,
  context,
  preview,
  heard,
  onOpen,
  ring,
  foot,
  viewed,
}: {
  readonly face: ReactNode;
  readonly title: string;
  readonly at: number | undefined;
  readonly unread: boolean;
  readonly context: ReactNode;
  readonly preview: string | undefined;
  readonly heard: string;
  readonly onOpen: () => void;
  readonly ring?: ReactNode | undefined;
  readonly foot?: ReactNode | undefined;
  readonly viewed: ReturnType<typeof useInViewModifiers>;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const inset = useRowInset();
  const { width: windowWidth } = useWindowDimensions();
  const faceSize = LAYOUT_SIZE.INBOX_ROW.FACE;
  const words = inset.margin + faceSize + GLYPH_GAP.MESSAGE;
  const footRoom = Math.min(windowWidth, READING_WIDTH) - words - inset.margin;
  const time = at === undefined ? null : <RowTime at={at} />;

  const titleLine = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.INBOX_TITLE, weight: "bold" }),
        foregroundStyle(colors.TEXT),
        lineLimit(large ? TITLE_LINES.ACCESSIBILITY : 1),
      ]}
    >
      {title}
    </Text>
  );

  return (
    <VStack
      alignment="leading"
      spacing={0}
      modifiers={[...viewed, frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
    >
      <HStack alignment="top" spacing={0}>
        <Button
          onPress={onOpen}
          modifiers={[
            buttonStyle("plain"),
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            accessibilityLabel(title),
            accessibilityValue(heard),
            accessibilityAddTraits(["isLink"]),
            accessibilityHint(EARLIER_HINT),
          ]}
        >
          <HStack
            alignment="top"
            spacing={0}
            modifiers={[
              padding({
                trailing: ring === undefined ? inset.margin : 0,
                vertical: SPACE_OFF_GRID.S2_5,
              }),
              frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
              SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
            ]}
          >
            <HStack modifiers={[frame({ width: inset.margin, height: faceSize })]}>
              <UnreadDot unread={unread} />
            </HStack>
            <HStack alignment="top" spacing={GLYPH_GAP.MESSAGE}>
              {face}
              <VStack alignment="leading" spacing={ROW_INSET.ACTIVITY_LINE_GAP}>
                {large ? (
                  <VStack alignment="leading" spacing={ROW_INSET.ACTIVITY_LINE_GAP}>
                    {titleLine}
                    {time}
                  </VStack>
                ) : (
                  <HStack alignment="firstTextBaseline" spacing={GLYPH_GAP.ROW}>
                    {titleLine}
                    <Spacer />
                    {time}
                  </HStack>
                )}
                {context}
                {preview === undefined || preview.length === 0 ? null : (
                  <Text
                    modifiers={[
                      font({ textStyle: TYPE_ROLE.INBOX_PREVIEW }),
                      foregroundStyle(colors.TEXT),
                      lineLimit(large ? PREVIEW_LINES.ACCESSIBILITY : PREVIEW_LINES.STANDARD),
                      frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
                    ]}
                  >
                    {preview}
                  </Text>
                )}
              </VStack>
            </HStack>
          </HStack>
        </Button>
        {ring === undefined ? null : (
          <HStack modifiers={[padding({ trailing: GLYPH_GAP.COMPACT })]}>{ring}</HStack>
        )}
      </HStack>
      {foot === undefined || foot === null ? null : (
        <HStack
          modifiers={[
            padding({ leading: words, trailing: inset.margin, bottom: SPACE_OFF_GRID.S2_5 }),
          ]}
        >
          <HostedRoom width={footRoom}>{foot}</HostedRoom>
        </HStack>
      )}
      <Divider modifiers={[foregroundStyle(colors.CHIP_EDGE), padding({ leading: words })]} />
    </VStack>
  );
}

function summaryHeard(parts: readonly (string | undefined)[]): string {
  return parts.filter((part) => part !== undefined && part.length > 0).join(", ");
}

export interface FeedCardMessage {
  readonly id: string;
  readonly writer: ThreadMessage["writer"];
  readonly at: number;
  readonly words: string;
  readonly media?: readonly ThreadMedia[] | undefined;
  readonly wordPictures?: ThreadMessage["wordPictures"] | undefined;
  readonly wordPicture?: ThreadMessage["wordPicture"] | undefined;
  readonly pictureScope?: ThreadMessage["pictureScope"] | undefined;
  readonly drawnMedia?: boolean | undefined;
  readonly stamp?: ThreadMessage["stamp"] | undefined;
  readonly answered?: ThreadMessage["answered"] | undefined;
  readonly values?: ThreadMessage["values"] | undefined;
  readonly settles?: ThreadMessage["settles"] | undefined;
  readonly files?: number | undefined;
  readonly continues?: boolean | undefined;
}

export const FEED_CARD_LOOK = {
  DIGEST: "digest",
  THREAD: "thread",
} as const;

export type FeedCardLook = (typeof FEED_CARD_LOOK)[keyof typeof FEED_CARD_LOOK];

const CARD_SPACING = {
  [FEED_CARD_LOOK.DIGEST]: {
    EDGE: SPACE_OFF_GRID.S2_5,
    UNDER_HEAD: SPACE.S2,
    WRITER_GAP: SPACE.S2,
    RUN_GAP: SPACE.S2,
  },
  [FEED_CARD_LOOK.THREAD]: {
    EDGE: SPACE.S4,
    UNDER_HEAD: SPACE.S4,
    WRITER_GAP: LAYOUT_SIZE.MESSAGE.WRITER_GAP,
    RUN_GAP: LAYOUT_SIZE.MESSAGE.RUN_GAP,
  },
} as const;

const NO_OPEN_LINK = (): void => undefined;

const NO_MEDIA: readonly ThreadMedia[] = [];

export type { FeedCardEarlier };

function FeedNewRule({ unread }: { readonly unread: boolean }) {
  const colors = useColors();

  return (
    <HStack
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[accessibilityElement("ignore"), accessibilityLabel(INBOX_FEED_WORDS.NEW)]}
    >
      <VStack>
        <Divider
          modifiers={[SwiftModifiers.overlay({ color: unread ? colors.ACCENT : colors.CHIP_EDGE })]}
        />
      </VStack>
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.TIME, weight: "semibold" }),
          foregroundStyle(unread ? colors.ACCENT_TEXT : colors.TEXT_MUTED),
          fixedSize(),
        ]}
      >
        {INBOX_FEED_WORDS.NEW}
      </Text>
    </HStack>
  );
}

function FeedMessageRow({
  message,
  room,
  margin,
  drawing,
  look,
}: {
  readonly message: FeedCardMessage;
  readonly room: number;
  readonly margin: number;
  readonly look: FeedCardLook;
  readonly drawing: ThreadDrawing;
}) {
  const colors = useColors();
  const head = message.continues !== true;
  const { writer } = message;
  const inThread = look === FEED_CARD_LOOK.THREAD;

  const richBody =
    feedCardMessageHasMedia(message) || (inThread && message.words.trim().length > 0);

  const body = richBody ? "" : feedCardMessageWords(message.words);
  const files = message.files ?? 0;
  const bleed = { start: margin + LAYOUT_SIZE.MESSAGE.SEAT, end: margin };

  const fileNote =
    files === 0
      ? undefined
      : !richBody &&
          body.length === 0 &&
          message.stamp === undefined &&
          message.answered === undefined
        ? `${MEDIA_SENT} ${countWords(files, MEDIA_NOUN)}`
        : countWords(files, MEDIA_NOUN);

  const writerHead = (
    <WriterHead writer={writer} settles={message.settles} time={<RowTime at={message.at} />} />
  );

  const content = (
    <VStack
      alignment="leading"
      spacing={SPACE.S1}
      modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
    >
      {head ? writerHead : null}
      <HostedRoom width={room}>
        <HostedMessageAnswer
          message={{ stamp: message.stamp, answered: message.answered, values: message.values }}
        />
      </HostedRoom>
      {richBody ? (
        <HostedRoom width={room}>
          <HostedViews matchContents={{ vertical: true }} bleed={bleed}>
            <PictureOriginProvider
              origin={{
                by: writer.name,
                at: message.at,
                mark: writer.agent
                  ? agentTitleMark({
                      face: writer.manager?.face,
                      harness: writer.harness,
                      working: writer.manager?.working ?? false,
                      fallbackAgent: true,
                    })
                  : undefined,
              }}
            >
              <MessageBody
                message={{
                  words: message.words,
                  typed: true,
                  media: message.media ?? NO_MEDIA,
                  wordPictures: message.wordPictures,
                  wordPicture: message.wordPicture,
                  pictureScope: message.pictureScope,
                }}
                drawing={drawing}
                width={room}
                bleed={bleed}
                placed={inThread && writer.agent}
              />
            </PictureOriginProvider>
          </HostedViews>
        </HostedRoom>
      ) : body.length === 0 ? null : (
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.INBOX_PREVIEW }),
            foregroundStyle(colors.TEXT),
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            fixedSize({ horizontal: false, vertical: true }),
          ]}
        >
          {body}
        </Text>
      )}
      {fileNote === undefined ? null : (
        <Text modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}>
          {fileNote}
        </Text>
      )}
    </VStack>
  );

  if (!head) {
    return (
      <HStack
        alignment="top"
        spacing={0}
        modifiers={[padding({ leading: LAYOUT_SIZE.MESSAGE.SEAT })]}
      >
        {content}
      </HStack>
    );
  }

  return (
    <HStack alignment="top" spacing={GLYPH_GAP.MESSAGE}>
      <HStack modifiers={[SwiftModifiers.zIndex(1)]}>
        <WriterSeat writer={writer} />
      </HStack>
      {content}
    </HStack>
  );
}

export function FeedCard({
  title,
  place,
  settled: settledWords,
  mark,
  unread,
  need,
  reminder,
  at,
  root,
  replies = [],
  newAboveRoot = false,
  newAt,
  earlier,
  repository,
  onOpenLink,
  pictureSource,
  pictureSize,
  onRetryPicture,
  videoAt,
  onOpenThread,
  foot,
  footElsewhere = false,
  onInView,
  look = FEED_CARD_LOOK.DIGEST,
}: {
  readonly title: string;
  readonly place: string;
  readonly settled?: string | undefined;
  readonly mark?: FeedPlaceMark | undefined;
  readonly unread: boolean;
  readonly need?: string | undefined;
  readonly reminder?: MessageReminded | undefined;
  readonly at: number | undefined;
  readonly root?: FeedCardMessage | undefined;
  readonly replies?: readonly FeedCardMessage[] | undefined;
  readonly newAboveRoot?: boolean | undefined;
  readonly newAt?: number | undefined;
  readonly earlier?: FeedCardEarlier | undefined;
  readonly repository?: string | null | undefined;
  readonly onOpenLink?: ((address: string) => void) | undefined;
  readonly pictureSource?: ThreadDrawing["pictureSource"] | undefined;
  readonly pictureSize?: ThreadDrawing["pictureSize"] | undefined;
  readonly onRetryPicture?: ThreadDrawing["onRetryPicture"] | undefined;
  readonly videoAt?: ThreadDrawing["videoAt"] | undefined;
  readonly onOpenThread: () => void;
  readonly foot?: ((boxed: boolean) => ReactNode) | undefined;
  readonly footElsewhere?: boolean | undefined;
  readonly look?: FeedCardLook | undefined;
  readonly onInView?: ((inView: boolean) => void) | undefined;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const inset = useRowInset();
  const { width: windowWidth } = useWindowDimensions();
  const viewed = useInViewModifiers(onInView);
  const row = useRecycledRow();
  const settled = need === undefined ? settledWords : undefined;
  const spacing = CARD_SPACING[look];
  const margin = look === FEED_CARD_LOOK.THREAD ? LAYOUT_MARGIN.NARROW : inset.margin;
  const words = margin + LAYOUT_SIZE.MESSAGE.SEAT;
  const footRoom = Math.max(0, Math.min(windowWidth, READING_WIDTH) - words - margin);
  const newest = replies.at(-1) ?? root;
  const shownAt = at ?? newest?.at;
  const time = shownAt === undefined ? null : <RowTime at={shownAt} />;
  const heardAt = useAgeWhile(shownAt, useVoiceOver());

  const drawing: ThreadDrawing = useMemo(
    () => ({
      repository,
      onOpenLink: onOpenLink ?? NO_OPEN_LINK,
      pictureSource,
      pictureSize,
      onRetryPicture,
      videoAt,
    }),
    [repository, onOpenLink, pictureSource, pictureSize, onRetryPicture, videoAt],
  );

  const titleLine = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.INBOX_TITLE, weight: "bold" }),
        foregroundStyle(colors.TEXT),
        lineLimit(large ? TITLE_LINES.ACCESSIBILITY : 1),
      ]}
    >
      {title}
    </Text>
  );

  const heard = summaryHeard([
    unread ? UNREAD_WORDS : undefined,
    need ?? settled,
    place,
    placeLock(mark),
    newest === undefined ? undefined : `${newest.writer.name}: ${plainWords(newest.words)}`,
    shownAt === undefined ? undefined : sinceHeard(shownAt, heardAt),
  ]);

  const reminded =
    reminder === undefined ? null : (
      <ReminderMark
        at={reminder.at}
        tone={REMINDER_MARK_TONE.ATTENTION}
        onRemove={reminder.onRemove}
      />
    );

  const footed =
    foot === undefined ? (
      reminded
    ) : (
      <VStack alignment="leading" spacing={SPACE.S2}>
        {reminded}
        <CardFoot key={row} row={row} width={footRoom} elsewhere={footElsewhere} foot={foot} />
      </VStack>
    );

  const hasEarlier = hasEarlierReplies(earlier);

  const hasMessages = root !== undefined || replies.length > 0 || hasEarlier;

  return (
    <VStack
      alignment="leading"
      spacing={0}
      modifiers={[...viewed, frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
    >
      <HStack alignment="top" spacing={0}>
        <Button
          onPress={onOpenThread}
          modifiers={[
            buttonStyle("plain"),
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            accessibilityLabel(title),
            accessibilityValue(heard),
            accessibilityAddTraits(["isLink"]),
            accessibilityHint(EARLIER_HINT),
          ]}
        >
          <HStack
            alignment="top"
            spacing={0}
            modifiers={[
              padding({
                trailing: margin,
                top: spacing.EDGE,
                bottom: hasMessages ? spacing.UNDER_HEAD : spacing.EDGE,
              }),
              frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
              SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
            ]}
          >
            <HStack modifiers={[frame({ width: margin, height: MARK_SIZE.ROW_MARK })]}>
              <UnreadDot unread={unread} />
            </HStack>
            <VStack alignment="leading" spacing={ROW_INSET.ACTIVITY_LINE_GAP}>
              {large ? (
                <VStack alignment="leading" spacing={ROW_INSET.ACTIVITY_LINE_GAP}>
                  {titleLine}
                  {time}
                </VStack>
              ) : (
                <HStack alignment="firstTextBaseline" spacing={GLYPH_GAP.ROW}>
                  {titleLine}
                  <Spacer />
                  {time}
                </HStack>
              )}
              <FeedContext place={place} mark={mark} need={need} settled={settled} />
            </VStack>
          </HStack>
        </Button>
      </HStack>
      {hasMessages ? (
        <VStack
          alignment="leading"
          spacing={spacing.RUN_GAP}
          modifiers={[
            padding({
              leading: margin,
              trailing: margin,
              bottom: spacing.EDGE,
            }),
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
          ]}
        >
          {newAboveRoot ? <FeedNewRule unread={unread} /> : null}
          {root === undefined ? null : (
            <FeedMessageRow
              message={root}
              room={footRoom}
              margin={margin}
              drawing={drawing}
              look={look}
            />
          )}
          {hasEarlier ? <EarlierRepliesRow earlier={earlier} /> : null}
          {replies.map((reply, index) => {
            const leads = index === 0 && (root === undefined || hasEarlier);
            const lead = leads ? 0 : spacing.WRITER_GAP - spacing.RUN_GAP;

            return (
              <Fragment key={reply.id}>
                {index === newAt ? (
                  <HStack modifiers={[padding({ top: lead })]}>
                    <FeedNewRule unread={unread} />
                  </HStack>
                ) : null}
                <HStack modifiers={[padding({ top: reply.continues === true ? 0 : lead })]}>
                  <FeedMessageRow
                    message={reply}
                    room={footRoom}
                    margin={margin}
                    drawing={drawing}
                    look={look}
                  />
                </HStack>
              </Fragment>
            );
          })}
        </VStack>
      ) : null}
      {footed === undefined || footed === null ? null : (
        <HStack modifiers={[padding({ leading: words, trailing: margin, bottom: spacing.EDGE })]}>
          <HostedRoom width={footRoom}>{footed}</HostedRoom>
        </HStack>
      )}
      <Divider modifiers={[foregroundStyle(colors.CHIP_EDGE), padding({ leading: margin })]} />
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

function CardFoot({
  row,
  width,
  elsewhere,
  foot,
}: {
  readonly row: string | undefined;
  readonly width: number;
  readonly elsewhere: boolean;
  readonly foot: (boxed: boolean) => ReactNode;
}) {
  const rest = useContext(FeedRest);
  const place = useContext(FootPlaceContext);
  const [shown, show] = useState(false);
  const [seen, see] = useState(() => boxedAtMount(place, row, width));
  const held = heldFootHeight(row, width);
  const paced = !seen && !elsewhere && place !== undefined && footSeen(row) && held !== undefined;
  const boxed = feedFootOf({ seen, elsewhere }) === FEED_FOOT.BOX;

  useEffect(() => {
    if (seen) seeFoot(row);
  }, [seen, row]);

  useEffect(() => {
    if (!paced || place === undefined) return;

    return waitToBoxFoot(place.feet, () => see(true));
  }, [paced, place]);

  useEffect(() => {
    if (seen || paced || !shown) return;

    const saw = () => see(true);

    if (place !== undefined && place.feet.veil !== undefined) {
      boxWhenShown(place.feet, saw);

      return;
    }

    if (rest.resting()) {
      saw();

      return;
    }

    return rest.onRest(saw);
  }, [seen, paced, shown, rest, place]);

  const modifiers = useMemo(
    () => [
      frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ...(paced && held !== undefined ? [frame({ height: held, alignment: "top" })] : []),
      ...(boxed && row !== undefined
        ? [onGeometryChange(({ height }) => holdFootHeight(row, width, height))]
        : []),
      onAppear(() => (paced ? see(true) : show(true))),
      onDisappear(() => show(false)),
    ],
    [boxed, held, row, width, paced],
  );

  return (
    <VStack alignment="leading" spacing={SPACE.S2} modifiers={modifiers}>
      {foot(boxed)}
    </VStack>
  );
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

export const FEED_NOTICE_TONE = {
  FAILED: "failed",
  NEWS: "news",
} as const;

type FeedNoticeTone = (typeof FEED_NOTICE_TONE)[keyof typeof FEED_NOTICE_TONE];

export function FeedNotice({
  title,
  agent,
  words,
  at,
  tone = FEED_NOTICE_TONE.FAILED,
  foot,
  onOpen,
  onInView,
}: {
  readonly title: string;
  readonly agent: Omit<Extract<FeedPlaceMark, { readonly status?: undefined }>, "status">;
  readonly words: string;
  readonly at: number | undefined;
  readonly tone?: FeedNoticeTone | undefined;
  readonly foot?: ReactNode | undefined;
  readonly onOpen: () => void;
  readonly onInView?: ((inView: boolean) => void) | undefined;
}) {
  const viewed = useInViewModifiers(onInView);
  const failed = tone === FEED_NOTICE_TONE.FAILED;
  const heardAt = useAgeWhile(at, useVoiceOver());

  return (
    <FeedSummary
      face={
        <AgentTile face={agent.face} harness={agent.harness} size={LAYOUT_SIZE.INBOX_ROW.FACE} />
      }
      title={title}
      at={at}
      unread={false}
      context={failed ? <FeedContext failed={words} /> : <FeedContext need={words} />}
      preview={undefined}
      heard={summaryHeard([words, at === undefined ? undefined : sinceHeard(at, heardAt)])}
      onOpen={onOpen}
      foot={foot}
      viewed={viewed}
    />
  );
}
