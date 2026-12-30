import { callHeading } from "@repo/features/time-format";
import { SHOW_LESS_WORDS, SHOW_MORE_WORDS } from "@repo/features/words";
import type { ReactNode } from "react";
import { type DimensionValue, StyleSheet, View } from "react-native";
import { useScaledSize, useTextScale } from "./accessibility.js";
import { useCardStyle } from "./card.js";
import { foldedQuoteHeight, QUOTE_LINES, quoteFolds } from "./message-quote-card-model.js";
import { useMinute } from "./minute.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { useRecycledRowState } from "./recycled-row.js";
import { ReplayPrivate } from "./replay-private.js";
import { useColors } from "./tokens/colors.js";
import { CARD_SIZE, MARK_SIZE, RADIUS, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const FOLD_REACH = SPACE.S3;

const SKELETON_WIDTH = {
  NAME: "40%",
  SOURCE: "60%",
  LINES: ["60%", "90%", "75%"],
} as const;

const styles = StyleSheet.create({
  card: { gap: CARD_SIZE.GAP },
  head: { flexDirection: "row", alignItems: "center", gap: SPACE.S2 },
  heading: { flex: 1, minWidth: 0 },
  writer: { flexDirection: "row", alignItems: "baseline", gap: SPACE.S2 },
  name: { flexShrink: 1, fontSize: ROLE_SIZE.WRITER, fontWeight: "600" },
  author: { flexShrink: 1 },
  faceBlank: {
    width: MARK_SIZE.AVATAR,
    height: MARK_SIZE.AVATAR,
    borderRadius: RADIUS.PILL,
  },
  time: { fontSize: ROLE_SIZE.STAMP },
  source: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: SPACE.S1,
    rowGap: SPACE.S1,
  },
  sourceWords: { fontSize: ROLE_SIZE.TIME },
  folded: { overflow: "hidden" },
  fold: { alignSelf: "flex-start" },
  foldWords: { fontSize: ROLE_SIZE.TIME },
  bar: { borderRadius: RADIUS.S },
  barLine: { flexDirection: "row", alignItems: "center" },
  bars: { gap: SPACE.S3, paddingVertical: SPACE_OFF_GRID.S1_5 },
  words: { fontSize: ROLE_SIZE.MESSAGE.SIZE, lineHeight: ROLE_SIZE.MESSAGE.LINE_HEIGHT },
});

function QuoteNamed({
  name,
  at,
  openHint,
  onOpen,
  onAuthor,
}: {
  readonly name: string;
  readonly at: number;
  readonly openHint: string;
  readonly onOpen: (() => void) | undefined;
  readonly onAuthor: (() => void) | undefined;
}) {
  const colors = useColors();
  const now = useMinute();
  const time = callHeading(at, now);

  const nameWords = (
    <Text numberOfLines={1} style={[styles.name, { color: colors.TEXT }]}>
      {name}
    </Text>
  );

  const timeWords = <Text style={[styles.time, { color: colors.TEXT_MUTED }]}>{time}</Text>;

  const opens = {
    onPress: onOpen,
    disabled: onOpen === undefined,
    accessibilityRole: onOpen === undefined ? "text" : "link",
    accessibilityHint: onOpen === undefined ? undefined : openHint,
  } as const;

  if (onAuthor === undefined) {
    return (
      <Press {...opens} accessibilityLabel={`${name}, ${time}`} style={styles.writer}>
        {nameWords}
        {timeWords}
      </Press>
    );
  }

  return (
    <View style={styles.writer}>
      <Press
        onPress={onAuthor}
        accessibilityRole="link"
        accessibilityLabel={name}
        style={styles.author}
      >
        {nameWords}
      </Press>
      <Press {...opens} accessibilityLabel={time}>
        {timeWords}
      </Press>
    </View>
  );
}

function FoldedQuote({
  onOpen,
  children,
}: {
  readonly onOpen: (() => void) | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();
  const foldedHeight = foldedQuoteHeight(useTextScale());
  const [folded, setFolded] = useRecycledRowState(true);
  const [wholeHeight, setWholeHeight] = useRecycledRowState(0);

  return (
    <>
      <Press accessible={false} onPress={onOpen} disabled={onOpen === undefined}>
        <View style={folded ? [styles.folded, { maxHeight: foldedHeight }] : undefined}>
          <View onLayout={({ nativeEvent }) => setWholeHeight(nativeEvent.layout.height)}>
            {children}
          </View>
        </View>
      </Press>
      {quoteFolds(wholeHeight, foldedHeight) ? (
        <Press
          accessibilityRole="button"
          accessibilityState={{ expanded: !folded }}
          hitSlop={FOLD_REACH}
          onPress={() => setFolded((was) => !was)}
          style={styles.fold}
        >
          <Text style={[styles.foldWords, { color: colors.TEXT_MUTED }]}>
            {folded ? SHOW_MORE_WORDS : SHOW_LESS_WORDS}
          </Text>
        </Press>
      ) : null}
    </>
  );
}

export function MessageQuoteCard({
  face,
  name,
  at,
  sourceWords,
  source,
  words,
  openHint,
  onOpen,
  onAuthor,
  placeholder,
  children,
}: {
  readonly face: ReactNode;
  readonly name: string;
  readonly at: number;
  readonly sourceWords: string;
  readonly source: ReactNode;
  readonly words: string;
  readonly openHint: string;
  readonly onOpen: (() => void) | undefined;
  readonly onAuthor?: (() => void) | undefined;
  readonly placeholder?: string | undefined;
  readonly children?: ReactNode;
}) {
  const colors = useColors();
  const card = useCardStyle(true);

  const quote = (
    <ReplayPrivate style={[...card, styles.card]}>
      <View style={styles.head}>
        {face}
        <View style={styles.heading}>
          {placeholder === undefined ? (
            <QuoteNamed
              name={name}
              at={at}
              openHint={openHint}
              onOpen={onOpen}
              onAuthor={onAuthor}
            />
          ) : (
            <View style={styles.barLine}>
              <Text style={styles.name}> </Text>
              <QuoteBar width={SKELETON_WIDTH.NAME} />
            </View>
          )}
          <View style={styles.source}>
            {sourceWords === "" ? null : (
              <Text style={[styles.sourceWords, { color: colors.TEXT_MUTED }]}>{sourceWords}</Text>
            )}
            {source}
          </View>
        </View>
      </View>
      {children === undefined ? (
        <Press
          onPress={onOpen}
          disabled={onOpen === undefined}
          accessibilityRole={onOpen === undefined ? "text" : "link"}
          accessibilityLabel={words}
          accessibilityHint={onOpen === undefined ? undefined : openHint}
        >
          <Text numberOfLines={QUOTE_LINES} style={[styles.words, { color: colors.TEXT }]}>
            {words}
          </Text>
        </Press>
      ) : (
        <FoldedQuote onOpen={onOpen}>{children}</FoldedQuote>
      )}
    </ReplayPrivate>
  );

  if (placeholder === undefined) return quote;

  return (
    <View accessible accessibilityLabel={placeholder}>
      {quote}
    </View>
  );
}

function QuoteBar({ width }: { readonly width: DimensionValue }) {
  const colors = useColors();
  const height = useScaledSize(MARK_SIZE.SMALL_GLYPH);

  return <View style={[styles.bar, { width, height, backgroundColor: colors.CHIP_EDGE }]} />;
}

function QuoteFaceBlank() {
  const colors = useColors();

  return <View style={[styles.faceBlank, { backgroundColor: colors.CHIP_EDGE }]} />;
}

export function MessageQuoteCardSkeleton({ heard }: { readonly heard: string }) {
  return (
    <MessageQuoteCard
      face={<QuoteFaceBlank />}
      name=""
      at={0}
      sourceWords=" "
      source={<QuoteBar width={SKELETON_WIDTH.SOURCE} />}
      words=""
      openHint=""
      onOpen={undefined}
      placeholder={heard}
    >
      <View style={styles.bars}>
        {SKELETON_WIDTH.LINES.map((width) => (
          <QuoteBar key={width} width={width} />
        ))}
      </View>
    </MessageQuoteCard>
  );
}
