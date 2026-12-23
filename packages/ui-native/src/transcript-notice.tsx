import { CHAT_RUN, CHAT_SIDE } from "@repo/features/chat-place";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { ChatBubble } from "./chat-bubble.js";
import { GLYPH, type Glyph, glyphSymbol } from "./glyph.js";
import { InlineHost } from "./inline-host.js";
import { Markdown } from "./markdown.js";
import { NativeText as Text } from "./native-text.js";
import { NoteLine } from "./note-line.js";
import { Press } from "./press.js";
import { toneColor, useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, MARK_SIZE, RADIUS, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { STATUS_TONE } from "./tokens/status-tone.js";
import { ROLE_SIZE } from "./tokens/type.js";
import {
  NOTICE_MARK,
  type NoticeMark,
  TRANSCRIPT_NOTICE,
  type TranscriptNotice,
} from "./transcript-model.js";

const HEARD = {
  COLLAPSED: "Collapsed",
  HINT: "Shows or hides why",
} as const;

const CARD_PADDING = SPACE_OFF_GRID.S2_5;

const NOTICE_GLYPH = {
  [NOTICE_MARK.COMPACTED]: GLYPH.COMPACTED,
  [NOTICE_MARK.NEW_SESSION]: GLYPH.NEW_SESSION,
  [NOTICE_MARK.MOVED]: GLYPH.MOVED,
  [NOTICE_MARK.FOLDER_FALLBACK]: GLYPH.HOST,
  [NOTICE_MARK.GOAL]: GLYPH.GOAL,
  [NOTICE_MARK.GOAL_MET]: GLYPH.GOAL_MET,
  [NOTICE_MARK.GOAL_PAUSED]: GLYPH.GOAL_PAUSED,
  [NOTICE_MARK.GOAL_RESUMED]: GLYPH.GOAL_RESUMED,
  [NOTICE_MARK.RESOLVED]: GLYPH.RESOLVED,
} as const satisfies Record<NoticeMark, Glyph>;

const styles = StyleSheet.create({
  card: {
    alignSelf: "stretch",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.L,
    overflow: "hidden",
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.S2,
    minHeight: LAYOUT_SIZE.CARD_LINE,
    paddingHorizontal: CARD_PADDING,
    paddingVertical: SPACE_OFF_GRID.S1_5,
  },
  lost: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE_OFF_GRID.S2_5,
    padding: CARD_PADDING,
  },
  lostWords: { flex: 1, gap: SPACE_OFF_GRID.S0_5 },
  workerLimit: { flexDirection: "row", alignItems: "center", gap: SPACE.S2 },
  limitPress: { alignSelf: "flex-start", marginTop: SPACE.S1 },
  body: { borderTopWidth: StyleSheet.hairlineWidth, padding: CARD_PADDING },
});

function ConnectionLostCard({
  words,
  caption,
  waiting,
}: {
  readonly words: string;
  readonly caption: string;
  readonly waiting: boolean;
}) {
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <View
      accessible
      accessibilityLabel={`${words}. ${caption}`}
      style={[
        styles.card,
        styles.lost,
        { backgroundColor: colors.SURFACE, borderColor: colors.CHIP_EDGE },
      ]}
    >
      <SymbolView
        name={glyphSymbol(GLYPH.CONNECTION_LOST)}
        size={glyph}
        tintColor={toneColor(colors, waiting ? STATUS_TONE.WORKING : STATUS_TONE.NEUTRAL)}
        accessibilityElementsHidden
      />
      <View style={styles.lostWords}>
        <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "500", color: colors.TEXT }}>
          {words}
        </Text>
        <Text style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>{caption}</Text>
      </View>
    </View>
  );
}

export interface UsageLimitReset {
  readonly words: string;
  readonly running: string;
  readonly busy: boolean;
  readonly use: () => void;
}

function UsageLimitCard({
  title,
  next,
  reset,
}: {
  readonly title: string;
  readonly next: string;
  readonly reset: UsageLimitReset | undefined;
}) {
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <View
      style={[
        styles.card,
        styles.lost,
        { backgroundColor: colors.SURFACE, borderColor: colors.CHIP_EDGE },
      ]}
    >
      <SymbolView
        name={glyphSymbol(GLYPH.TIME)}
        size={glyph}
        tintColor={toneColor(colors, STATUS_TONE.ATTENTION)}
        accessibilityElementsHidden
      />
      <View style={styles.lostWords}>
        <View accessible accessibilityLabel={`${title}. ${next}`}>
          <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "500", color: colors.TEXT }}>
            {title}
          </Text>
          <Text style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>{next}</Text>
        </View>
        {reset === undefined ? null : (
          <View style={styles.limitPress}>
            <InlineHost matchContents>
              <Button
                label={reset.busy ? reset.running : reset.words}
                look={BUTTON_LOOK.BORDERED}
                size={BUTTON_SIZE.SMALL}
                disabled={reset.busy}
                onPress={reset.use}
              />
            </InlineHost>
          </View>
        )}
      </View>
    </View>
  );
}

function WorkerLimitBubble({ words }: { readonly words: string }) {
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <ChatBubble side={CHAT_SIDE.RECEIVED} run={CHAT_RUN.ALONE}>
      <View accessible accessibilityLabel={words} style={styles.workerLimit}>
        <SymbolView
          name={glyphSymbol(GLYPH.TIME)}
          size={glyph}
          tintColor={toneColor(colors, STATUS_TONE.ATTENTION)}
          accessibilityElementsHidden
        />
        <Text style={{ flexShrink: 1, fontSize: ROLE_SIZE.MESSAGE.SIZE, color: colors.TEXT }}>
          {words}
        </Text>
      </View>
    </ChatBubble>
  );
}

function GoalCard({
  notice,
  width,
  repository,
  onToggle,
  onOpenLink,
}: {
  readonly notice: Extract<TranscriptNotice, { kind: typeof TRANSCRIPT_NOTICE.GOAL_CARD }>;
  readonly width: number;
  readonly repository: string | null | undefined;
  readonly onToggle: () => void;
  readonly onOpenLink: (address: string) => void;
}) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);
  const chevron = useScaledSize(MARK_SIZE.CHEVRON);
  const folds = notice.reason !== undefined;
  const lines = large ? undefined : 1;

  return (
    <View style={[styles.card, { backgroundColor: colors.SURFACE, borderColor: colors.CHIP_EDGE }]}>
      <Press
        disabled={!folds}
        onPress={onToggle}
        accessibilityRole={folds ? "button" : undefined}
        accessibilityState={folds ? { expanded: notice.open } : undefined}
        accessibilityLabel={notice.words}
        accessibilityValue={
          folds && !notice.open
            ? { text: [notice.turn, HEARD.COLLAPSED].filter(Boolean).join(", ") }
            : notice.turn === undefined
              ? undefined
              : { text: notice.turn }
        }
        accessibilityHint={folds ? HEARD.HINT : undefined}
        style={styles.head}
      >
        {folds ? (
          <SymbolView
            name={glyphSymbol(notice.open ? GLYPH.UNFOLDED : GLYPH.FOLDED)}
            size={chevron}
            tintColor={colors.TEXT_MUTED}
            style={{ width: glyph, height: glyph }}
            accessibilityElementsHidden
          />
        ) : null}
        <SymbolView
          name={glyphSymbol(notice.blocked ? GLYPH.GOAL_BLOCKED : GLYPH.GOAL)}
          size={glyph}
          tintColor={colors.TEXT_MUTED}
          accessibilityElementsHidden
        />
        <Text
          numberOfLines={lines}
          style={{ flexShrink: 0, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}
        >
          {notice.words}
        </Text>
        <Text
          numberOfLines={1}
          style={{ flex: 1, fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT }}
        >
          {notice.open ? "" : (notice.reason ?? "")}
        </Text>
        {notice.turn === undefined ? null : (
          <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}>
            {notice.turn}
          </Text>
        )}
      </Press>
      {notice.open && notice.reason !== undefined ? (
        <View style={[styles.body, { borderTopColor: colors.CHIP_EDGE }]}>
          <Markdown
            words={notice.reason}
            repository={repository}
            onOpenLink={onOpenLink}
            width={width - CARD_PADDING - CARD_PADDING}
          />
        </View>
      ) : null}
    </View>
  );
}

export function NoticeRow({
  notice,
  width,
  repository,
  reset,
  onToggle,
  onOpenLink,
}: {
  readonly notice: TranscriptNotice;
  readonly width: number;
  readonly repository: string | null | undefined;
  readonly reset?: UsageLimitReset | undefined;
  readonly onToggle: () => void;
  readonly onOpenLink: (address: string) => void;
}) {
  const colors = useColors();

  switch (notice.kind) {
    case TRANSCRIPT_NOTICE.LINE:
      return (
        <NoteLine
          glyph={NOTICE_GLYPH[notice.mark]}
          words={notice.words}
          glyphInk={
            notice.mark === NOTICE_MARK.GOAL_MET
              ? toneColor(colors, STATUS_TONE.COMPLETE)
              : undefined
          }
        />
      );
    case TRANSCRIPT_NOTICE.CONNECTION_LOST:
      return (
        <ConnectionLostCard
          words={notice.words}
          caption={notice.caption}
          waiting={notice.waiting}
        />
      );
    case TRANSCRIPT_NOTICE.USAGE_LIMIT:
      return (
        <UsageLimitCard
          title={notice.title}
          next={notice.next}
          reset={notice.pause ? reset : undefined}
        />
      );
    case TRANSCRIPT_NOTICE.WORKER_LIMIT:
      return <WorkerLimitBubble words={notice.words} />;
    case TRANSCRIPT_NOTICE.GOAL_CARD:
      return (
        <GoalCard
          notice={notice}
          width={width}
          repository={repository}
          onToggle={onToggle}
          onOpenLink={onOpenLink}
        />
      );
  }
}
