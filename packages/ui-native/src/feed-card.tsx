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
  menuIndicator,
  onAppear,
  onDisappear,
  onGeometryChange,
  padding,
  refreshable,
  scrollContentBackground,
  scrollDismissesKeyboard,
  scrollEdgeEffectStyle,
} from "@expo/ui/swift-ui/modifiers";
import { standsInView } from "@repo/features/feed-view-dwell";
import { INBOX_FEED_WORDS, moreRepliesWords } from "@repo/features/inbox-feed-model";
import { INBOX_EARLIER_WORDS, SETTLED_DID } from "@repo/features/inbox-list-model";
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
} from "./button.js";
import { TRY_AGAIN_WORDS } from "./empty-state.js";
import { feedCardMessageWords, rowsHoldingField } from "./feed-card-model.js";
import { type FieldRow, FieldRowContext } from "./field-row.js";
import { font } from "./font.js";
import { GLYPH, type Glyph } from "./glyph.js";
import { GlyphImage } from "./glyph-label.js";
import { PictureSetProvider } from "./held-menu.js";
import { HostedRoom } from "./hosted-views.js";
import { holdsPlace, keepsFieldInView, stackScrollEdge } from "./interactions.js";
import { useRowInset } from "./layout-margin.js";
import { RowTime, useRowSwipes } from "./list-row.js";
import { AGENT_TILE_LOOK } from "./mark-look.js";
import { AgentTile, FailedMark, TaskStatusMark, UnreadDot } from "./marks.js";
import {
  ALWAYS_RESTING,
  type ListNarrowing,
  type ListRest,
  NewAbovePill,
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
import { type BarMenu, BarMenuButton } from "./split-view.js";
import { Text } from "./text.js";
import { MessageAnswer, type ThreadMessage, WriterFace } from "./thread-page.js";
import { useColors } from "./tokens/colors.js";
import {
  CARD_SIZE,
  GLYPH_GAP,
  LAYOUT_SIZE,
  MARK_SIZE,
  PRESS_SIZE,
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

function FeedRow({
  swipes,
  children,
}: {
  readonly swipes: FeedSwipes;
  readonly children: ReactNode;
}) {
  const swiped = useRowSwipes(swipes.trailing, swipes.leading);

  return (
    <HStack
      modifiers={[
        ...(swiped === undefined ? [] : [swiped]),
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

interface SeenFeet {
  readonly seen: (row: string | undefined) => boolean;
  readonly see: (row: string | undefined) => void;
}

const NO_SEEN_FEET: SeenFeet = {
  seen: () => false,
  see: () => undefined,
};

function seenFeet(): SeenFeet {
  const seen = new Set<string>();

  return {
    seen: (row) => row !== undefined && seen.has(row),
    see: (row) => {
      if (row !== undefined) seen.add(row);
    },
  };
}

const FeedSeen = createContext<SeenFeet>(NO_SEEN_FEET);

function heldAfter(
  was: HeldField | undefined,
  held: HeldField,
  holds: boolean,
): HeldField | undefined {
  if (holds) return was?.key === held.key ? was : held;

  return was?.key === held.key ? undefined : was;
}

function useRowsHoldingField<Row extends { readonly key: string }>(
  next: readonly Row[],
  holding: string | undefined,
): readonly Row[] {
  const [drawn, setDrawn] = useState({ next, holding, rows: next });

  if (drawn.next === next && drawn.holding === holding) return drawn.rows;
  const rows = rowsHoldingField(drawn.rows, next, holding);
  setDrawn({ next, holding, rows });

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
  lead,
  leadShown,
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
  readonly lead?: ReactNode | undefined;
  readonly leadShown?: boolean | undefined;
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
  const rows = useRowsHoldingField(listed, holding?.key);
  const holds = holding !== undefined && rows.some((row) => row.key === holding.key);
  const lettingGo = holding !== undefined && holding.scope !== scope ? holding.key : undefined;

  const fieldRowOf = useCallback(
    (key: string): FieldRow => ({
      heard: (focused: boolean) => setHolding((was) => heldAfter(was, { key, scope }, focused)),
      letGo: key === lettingGo,
    }),
    [scope, lettingGo],
  );

  const rowKeys = useMemo(() => rows.map(feedRowKey), [rows]);

  const keys = useMemo(
    () => rows.flatMap((row) => (row.kind === FEED_ROW.ENTRY ? [row.key] : [])),
    [rows],
  );

  const chosenScope = scopes?.scopes.find((each) => each.selected)?.label;
  const chosenOrder = order?.scopes.find((each) => each.selected)?.label;

  const folds: ListNarrowing = useMemo(
    () => [chosenScope, chosenOrder, ...sections.map((section) => section.fold?.folded)],
    [chosenScope, chosenOrder, sections],
  );

  const lastKey = rowKeys.at(-1);
  const landed = useListNewAbove(keys, folds, undefined);
  const [feet] = useState(seenFeet);
  const shown = empty === undefined || empty === null || holds;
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
      const drawn = <FeedRow swipes={swipesOf?.(entry) ?? NO_SWIPES}>{card(entry)}</FeedRow>;

      return (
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
      );
    },
    [card, swipesOf, onAtEnd, lastKey, fieldRowOf],
  );

  return (
    <PictureSetProvider>
      <FeedRest value={landed.rest}>
        <FeedSeen value={feet}>
          <Overlay alignment="top">
            <List
              key={landed.drawn}
              modifiers={[
                listStyle("plain"),
                scrollContentBackground("hidden"),
                background(colors.GROUND),
                scrollDismissesKeyboard("interactively"),
                stackScrollEdge({ inline: true }),
                scrollEdgeEffectStyle("hard", "top"),
                holdsPlace(
                  shown
                    ? {
                        keys: rowKeys,
                        lead:
                          (scopes === undefined ? 0 : 1) +
                          (order === undefined ? 0 : 1) +
                          (notice === undefined ? 0 : 1) +
                          (catchUp === undefined ? 0 : 1) +
                          (leadShown === true ? 1 : 0) +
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
              {lead === undefined ? null : lead}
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
              <Spacer
                modifiers={[frame({ height: SPACE.S5 }), ...PLAIN_ROW, accessibilityHidden()]}
              />
            </List>
            <Overlay.Content>
              <NewAbovePill count={landed.count} onShow={landed.onShow} />
            </Overlay.Content>
          </Overlay>
        </FeedSeen>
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
    };

function PlaceMark({ mark }: { readonly mark: FeedPlaceMark }) {
  const size = useScaledSize(MARK_SIZE.GLYPH);

  if (mark.status !== undefined) return <TaskStatusMark status={mark.status} />;

  return (
    <AgentTile face={mark.face} harness={mark.harness} size={size} look={AGENT_TILE_LOOK.BARE} />
  );
}

export interface FeedCardStanding {
  readonly status: TaskStatus;
  readonly label: string;
  readonly settled?: string | undefined;
  readonly onPress?: (() => void) | undefined;
}

function FeedRing({ standing }: { readonly standing: FeedCardStanding }) {
  const pressArea = [
    frame({ width: PRESS_SIZE, height: PRESS_SIZE }),
    SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
  ];

  const mark = (
    <HStack modifiers={pressArea}>
      <TaskStatusMark status={standing.status} />
    </HStack>
  );

  if (standing.onPress === undefined) {
    return (
      <HStack modifiers={[accessibilityElement("ignore"), accessibilityLabel(standing.label)]}>
        {mark}
      </HStack>
    );
  }

  return (
    <Button
      onPress={standing.onPress}
      modifiers={[buttonStyle("plain"), accessibilityLabel(standing.label)]}
    >
      {mark}
    </Button>
  );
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

const HEAD_INSET = { horizontal: SPACE.S4, vertical: SPACE_OFF_GRID.S1_5 } as const;

export type FeedCardHeadStanding = Pick<FeedCardStanding, "status" | "label">;

const HEAD_MENU_ID = "feed-card-head-menu";

export function FeedCardHead({
  place,
  mark,
  title,
  need,
  standing,
  unread = false,
  menu,
}: {
  readonly place: string;
  readonly mark?: FeedPlaceMark | undefined;
  readonly title?: string | undefined;
  readonly need?: string | undefined;
  readonly standing?: FeedCardHeadStanding | undefined;
  readonly unread?: boolean | undefined;
  readonly menu?: BarMenu | undefined;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const lines = lineLimit(large ? CONTEXT_LINES.ACCESSIBILITY : 1);

  const said = font({
    textStyle: TYPE_ROLE.INBOX_CONTEXT,
    weight: unread ? "semibold" : "regular",
  });

  const titled = title !== undefined && title.length > 0 && title !== place;

  const placeMark =
    mark === undefined || (standing !== undefined && mark.status !== undefined) ? undefined : mark;

  const heard = summaryHeard([
    unread ? UNREAD_WORDS : undefined,
    need,
    standing?.label,
    place,
    titled ? title : undefined,
  ]);

  return (
    <VStack spacing={0}>
      <HStack
        spacing={GLYPH_GAP.REGULAR}
        modifiers={[
          padding(HEAD_INSET),
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
          background(colors.CHIP_HOVER),
        ]}
      >
        <HStack
          spacing={GLYPH_GAP.MESSAGE}
          modifiers={[
            accessibilityElement("ignore"),
            accessibilityLabel(heard),
            accessibilityAddTraits(["isHeader"]),
          ]}
        >
          {standing === undefined ? null : (
            <HStack modifiers={[frame({ width: MARK_SIZE.MESSAGE_FACE })]}>
              <TaskStatusMark status={standing.status} />
            </HStack>
          )}
          <HStack spacing={GLYPH_GAP.REGULAR}>
            {placeMark === undefined ? null : <PlaceMark mark={placeMark} />}
            <Text modifiers={[said, foregroundStyle(colors.TEXT), lines]}>{place}</Text>
            {titled ? (
              <>
                <Text modifiers={[said, foregroundStyle(colors.TEXT_MUTED)]}>{CONTEXT_PART}</Text>
                <Text modifiers={[said, foregroundStyle(colors.TEXT), lines]}>{title}</Text>
              </>
            ) : null}
            {need === undefined ? null : (
              <>
                <Text modifiers={[said, foregroundStyle(colors.TEXT_MUTED)]}>{CONTEXT_PART}</Text>
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.INBOX_CONTEXT, weight: "semibold" }),
                    foregroundStyle(colors.ACCENT_TEXT),
                    lineLimit(1),
                    fixedSize(),
                  ]}
                >
                  {need}
                </Text>
              </>
            )}
          </HStack>
        </HStack>
        <Spacer />
        {menu === undefined ? null : (
          <BarMenuButton
            menu={menu}
            modifiers={[
              buttonStyle("plain"),
              menuIndicator("hidden"),
              labelStyle("iconOnly"),
              fixedSize(),
              accessibilityLabel(menu.label),
              accessibilityIdentifier(HEAD_MENU_ID),
            ]}
          />
        )}
      </HStack>
      <Divider modifiers={[foregroundStyle(colors.CHIP_EDGE)]} />
    </VStack>
  );
}

export interface FeedCardMessage {
  readonly id: string;
  readonly writer: ThreadMessage["writer"];
  readonly at: number;
  readonly words: string;
  readonly typed?: boolean | undefined;
  readonly stamp?: ThreadMessage["stamp"] | undefined;
  readonly settles?: ThreadMessage["settles"] | undefined;
  readonly files?: number | undefined;
  readonly continues?: boolean | undefined;
}

export interface FeedCardEarlier {
  readonly count: number;
  readonly busy?: boolean | undefined;
  readonly failed?: boolean | undefined;
  readonly onOpen: () => void;
}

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

function FeedEarlierRow({ earlier }: { readonly earlier: FeedCardEarlier }) {
  const colors = useColors();

  if (earlier.failed === true) {
    return (
      <HStack spacing={SPACE_OFF_GRID.S2_5}>
        <ProblemLine text={INBOX_EARLIER_WORDS.EARLIER_NOT_READ} />
        <Button onPress={earlier.onOpen} modifiers={[buttonStyle("plain")]}>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
              foregroundStyle(colors.TEXT),
            ]}
          >
            {TRY_AGAIN_WORDS}
          </Text>
        </Button>
        <Spacer />
      </HStack>
    );
  }

  if (earlier.busy === true) {
    return (
      <HStack
        modifiers={[
          frame({ maxWidth: Number.POSITIVE_INFINITY, minHeight: SPACE.S8, alignment: "leading" }),
        ]}
      >
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {INBOX_EARLIER_WORDS.READING_EARLIER}
        </Text>
        <Spacer />
      </HStack>
    );
  }

  if (earlier.count <= 0) return null;
  const words = moreRepliesWords(earlier.count);

  return (
    <Button
      onPress={earlier.onOpen}
      modifiers={[
        buttonStyle("borderless"),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        accessibilityLabel(words),
      ]}
    >
      <HStack
        modifiers={[
          frame({ maxWidth: Number.POSITIVE_INFINITY, minHeight: SPACE.S8, alignment: "leading" }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
            foregroundStyle(colors.ACCENT_TEXT),
          ]}
        >
          {words}
        </Text>
        <Spacer />
      </HStack>
    </Button>
  );
}

function FeedMessageRow({ message }: { readonly message: FeedCardMessage }) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const head = message.continues !== true;
  const { writer } = message;
  const body = feedCardMessageWords(message.words);
  const files = message.files ?? 0;

  const fileNote =
    files === 0
      ? undefined
      : body.length === 0 && message.stamp === undefined
        ? `${MEDIA_SENT} ${countWords(files, MEDIA_NOUN)}`
        : countWords(files, MEDIA_NOUN);

  const named = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.WRITER, weight: "bold" }),
        foregroundStyle(colors.TEXT),
        lineLimit(large ? TITLE_LINES.ACCESSIBILITY : 1),
      ]}
    >
      {writer.name}
    </Text>
  );

  const name =
    message.settles === undefined ? (
      named
    ) : (
      <HStack spacing={GLYPH_GAP.ROW} alignment="firstTextBaseline">
        {named}
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.WRITER }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {SETTLED_DID[message.settles]}
        </Text>
      </HStack>
    );

  const time = <RowTime at={message.at} />;

  const writerHead = large ? (
    <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5}>
      {name}
      {time}
    </VStack>
  ) : (
    <HStack spacing={GLYPH_GAP.ROW} alignment="firstTextBaseline">
      {name}
      {time}
      <Spacer />
    </HStack>
  );

  const content = (
    <VStack
      alignment="leading"
      spacing={SPACE.S1}
      modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
    >
      {head ? writerHead : null}
      <MessageAnswer message={{ stamp: message.stamp, answered: undefined, values: undefined }} />
      {body.length === 0 ? null : (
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
      <HStack alignment="top" spacing={0} modifiers={[padding({ leading: SPACE.S12 })]}>
        {content}
      </HStack>
    );
  }

  return (
    <HStack alignment="top" spacing={GLYPH_GAP.MESSAGE}>
      <WriterFace writer={writer} />
      {content}
    </HStack>
  );
}

export function FeedCard({
  title,
  place,
  standing,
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
  onOpenThread,
  foot,
  onInView,
}: {
  readonly title: string;
  readonly place: string;
  readonly standing?: FeedCardStanding | undefined;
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
  readonly onOpenThread: () => void;
  readonly foot?: ((seen: boolean) => ReactNode) | undefined;
  readonly onInView?: ((inView: boolean) => void) | undefined;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const inset = useRowInset();
  const { width: windowWidth } = useWindowDimensions();
  const viewed = useInViewModifiers(onInView);
  const row = useRecycledRow();
  const settled = need === undefined ? standing?.settled : undefined;
  const faceSize = LAYOUT_SIZE.INBOX_ROW.FACE;
  const words = inset.margin + faceSize + GLYPH_GAP.MESSAGE;
  const footRoom = Math.min(windowWidth, READING_WIDTH) - words - inset.margin;
  const newest = replies.at(-1) ?? root;
  const shownAt = at ?? newest?.at;
  const time = shownAt === undefined ? null : <RowTime at={shownAt} />;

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
    newest === undefined ? undefined : `${newest.writer.name}: ${plainWords(newest.words)}`,
    shownAt === undefined ? undefined : sinceHeard(shownAt, Date.now()),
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
        <CardFoot key={row} row={row} foot={foot} />
      </VStack>
    );

  const hasEarlier =
    earlier !== undefined &&
    (earlier.count > 0 || earlier.failed === true || earlier.busy === true);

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
                trailing: standing === undefined ? inset.margin : 0,
                top: SPACE_OFF_GRID.S2_5,
                bottom: hasMessages ? SPACE.S2 : SPACE_OFF_GRID.S2_5,
              }),
              frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
              SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
            ]}
          >
            <HStack modifiers={[frame({ width: inset.margin, height: MARK_SIZE.ROW_MARK })]}>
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
        {standing === undefined ? null : (
          <HStack modifiers={[padding({ trailing: GLYPH_GAP.COMPACT })]}>
            <FeedRing standing={standing} />
          </HStack>
        )}
      </HStack>
      {hasMessages ? (
        <VStack
          alignment="leading"
          spacing={SPACE.S2}
          modifiers={[
            padding({
              leading: inset.margin,
              trailing: inset.margin,
              bottom: SPACE_OFF_GRID.S2_5,
            }),
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
          ]}
        >
          {newAboveRoot ? <FeedNewRule unread={unread} /> : null}
          {root === undefined ? null : <FeedMessageRow message={root} />}
          {hasEarlier ? <FeedEarlierRow earlier={earlier} /> : null}
          {replies.map((reply, index) => (
            <Fragment key={reply.id}>
              {index === newAt ? <FeedNewRule unread={unread} /> : null}
              <FeedMessageRow message={reply} />
            </Fragment>
          ))}
        </VStack>
      ) : null}
      {footed === undefined || footed === null ? null : (
        <HStack
          modifiers={[
            padding({ leading: words, trailing: inset.margin, bottom: SPACE_OFF_GRID.S2_5 }),
          ]}
        >
          <HostedRoom width={footRoom}>{footed}</HostedRoom>
        </HStack>
      )}
      <Divider
        modifiers={[foregroundStyle(colors.CHIP_EDGE), padding({ leading: inset.margin })]}
      />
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
  foot,
}: {
  readonly row: string | undefined;
  readonly foot: (seen: boolean) => ReactNode;
}) {
  const rest = useContext(FeedRest);
  const feet = useContext(FeedSeen);
  const [shown, show] = useState(false);
  const [seen, see] = useState(() => feet.seen(row));

  useEffect(() => {
    if (seen || !shown) return;

    const saw = () => {
      feet.see(row);
      see(true);
    };

    if (rest.resting()) {
      saw();

      return;
    }

    return rest.onRest(saw);
  }, [seen, shown, rest, feet, row]);

  const modifiers = useMemo(
    () => [
      frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      onAppear(() => show(true)),
      onDisappear(() => show(false)),
    ],
    [],
  );

  return (
    <VStack alignment="leading" spacing={SPACE.S2} modifiers={modifiers}>
      {foot(seen)}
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

  return (
    <FeedSummary
      face={
        <AgentTile
          face={agent.face}
          harness={agent.harness}
          size={LAYOUT_SIZE.INBOX_ROW.FACE}
          look={AGENT_TILE_LOOK.BARE}
        />
      }
      title={title}
      at={at}
      unread={false}
      context={failed ? <FeedContext failed={words} /> : <FeedContext need={words} />}
      preview={undefined}
      heard={summaryHeard([words, at === undefined ? undefined : sinceHeard(at, Date.now())])}
      onOpen={onOpen}
      foot={foot}
      viewed={viewed}
    />
  );
}
