import { CHANGES_COUNT } from "@repo/features/changed-files";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { ReactNode } from "react";
import { Image, StyleSheet, type TextStyle, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { GLYPH, type Glyph, UNASSIGNED_UNDER } from "./glyph.js";
import { BUZZ, buzz } from "./haptics.js";
import { type IntegrationMarkAsset, TEMPLATE_MARK_ASSETS } from "./integration-marks.js";
import { KIND_BADGE_WORDS, type KindBadgeKind } from "./kind-badge.js";
import { LINE_SIGN, lineCount, lineCountInk } from "./line-counts.js";
import { useFacesShowWork } from "./marks.js";
import { MenuButton } from "./menu-button.js";
import { AgentFace } from "./message-row.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeWorkingFace, NativeWorkingMark } from "./native-marks.js";
import { NativeTaskStatusMark } from "./native-row-marks.js";
import { NativeText } from "./native-text.js";
import { Press } from "./press.js";
import type { PushRowGoes } from "./push-row-goes.js";
import { FOLD_HEARD, FOLD_TURN, type FoldWords, type RowFold } from "./row-look.js";
import type { RowSubmenu } from "./row-menu-model.js";
import { submenuGroups } from "./row-menu-model.js";
import { type StatusTone, toneColor, useColors } from "./tokens/colors.js";
import {
  BADGE_INSET,
  GLYPH_GAP,
  MARK_SIZE,
  PRESS_SIZE,
  RADIUS_OFF_GRID,
  SPACE,
} from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const STATUS_WORD = "Status";

const HALF_TURN = 180;

const RING_LINE = 10 / 58;

const RING_TRACK_OPACITY = 0.2;

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  centered: { alignItems: "center", justifyContent: "center" },
  over: { position: "absolute" },
  half: { position: "absolute", top: 0, bottom: 0, overflow: "hidden" },
  badge: {
    paddingHorizontal: BADGE_INSET.HORIZONTAL,
    paddingVertical: BADGE_INSET.VERTICAL,
    borderRadius: RADIUS_OFF_GRID.BADGE,
  },
  badgeWords: { fontSize: ROLE_SIZE.BADGE, fontWeight: "600" },
  figures: { fontVariant: ["tabular-nums"] },
});

export function RowWords({
  size = ROLE_SIZE.ROW_LINE,
  ink,
  weight,
  lines,
  figures = false,
  style,
  children,
}: {
  readonly size?: number | undefined;
  readonly ink: string;
  readonly weight?: TextStyle["fontWeight"] | undefined;
  readonly lines?: number | undefined;
  readonly figures?: boolean | undefined;
  readonly style?: TextStyle | undefined;
  readonly children: ReactNode;
}) {
  return (
    <NativeText
      numberOfLines={lines}
      style={[
        { flexShrink: 1, fontSize: size, color: ink, fontWeight: weight },
        figures ? styles.figures : undefined,
        style,
      ]}
    >
      {children}
    </NativeText>
  );
}

export function NativeToneGlyph({
  glyph,
  tone,
  size: given = ROLE_SIZE.TIME,
}: {
  readonly glyph: Glyph;
  readonly tone: StatusTone;
  readonly size?: number | undefined;
}) {
  const colors = useColors();

  return <NativeGlyph glyph={glyph} size={useScaledSize(given)} color={toneColor(colors, tone)} />;
}

export function NativeRailWell({
  size,
  fill,
  children,
}: {
  readonly size: number;
  readonly fill: string;
  readonly children: ReactNode;
}) {
  return (
    <View
      style={[
        styles.centered,
        { width: size, height: size, borderRadius: RADIUS_OFF_GRID.BLOCK, backgroundColor: fill },
      ]}
    >
      {children}
    </View>
  );
}

export function NativeAgentTile({
  harness,
  face,
  size,
  working = false,
}: {
  readonly harness?: ModelProvider | undefined;
  readonly face?: ManagerFace | undefined;
  readonly size: number;
  readonly working?: boolean | undefined;
}) {
  const showsWork = useFacesShowWork();

  if (face !== undefined) return <NativeWorkingFace face={face} size={size} working={working} />;

  return working && showsWork ? (
    <View style={[styles.centered, { width: size, height: size }]}>
      <NativeWorkingMark />
    </View>
  ) : (
    <AgentFace harness={harness} size={size} />
  );
}

export function NativeKindBadge({ kind }: { readonly kind: KindBadgeKind }) {
  const colors = useColors();

  return (
    <View style={[styles.badge, { backgroundColor: colors.FILL_STRONG }]}>
      <NativeText numberOfLines={1} style={[styles.badgeWords, { color: colors.TEXT_MUTED }]}>
        {KIND_BADGE_WORDS[kind]}
      </NativeText>
    </View>
  );
}

export function NativeUnassignedMark({ size }: { readonly size: number }) {
  const colors = useColors();

  return (
    <View>
      <View style={[styles.over, { opacity: UNASSIGNED_UNDER.opacity }]}>
        <NativeGlyph glyph={UNASSIGNED_UNDER.glyph} size={size} color={colors.TEXT_MUTED} />
      </View>
      <NativeGlyph glyph={GLYPH.UNASSIGNED} size={size} color={colors.TEXT_MUTED} />
    </View>
  );
}

function RingHalf({
  size,
  line,
  ink,
  right,
  turn,
}: {
  readonly size: number;
  readonly line: number;
  readonly ink: string;
  readonly right: boolean;
  readonly turn: number;
}) {
  const ring = {
    width: size,
    height: size,
    borderRadius: size / 2,
    borderWidth: line,
  } as const;

  return (
    <View style={[styles.half, { width: size / 2, left: right ? size / 2 : 0 }]}>
      <View
        style={{
          width: size,
          height: size,
          left: right ? -size / 2 : 0,
          transform: [{ rotate: `${turn - HALF_TURN}deg` }],
        }}
      >
        <View style={[styles.half, { width: size / 2, left: right ? size / 2 : 0 }]}>
          <View style={[ring, { left: right ? -size / 2 : 0, borderColor: ink }]} />
        </View>
      </View>
    </View>
  );
}

export function ProgressRing({
  share,
  size,
  ink,
  line = size * RING_LINE,
}: {
  readonly share: number;
  readonly size: number;
  readonly ink: string;
  readonly line?: number | undefined;
}) {
  const turned = share * HALF_TURN * 2;

  return (
    <View style={{ width: size, height: size }}>
      <View
        style={[
          styles.over,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: line,
            borderColor: ink,
            opacity: RING_TRACK_OPACITY,
          },
        ]}
      />
      <RingHalf size={size} line={line} ink={ink} right turn={Math.min(turned, HALF_TURN)} />
      <RingHalf
        size={size}
        line={line}
        ink={ink}
        right={false}
        turn={Math.max(turned - HALF_TURN, 0)}
      />
    </View>
  );
}

export function NativeSubTaskProgress({
  done,
  total,
}: {
  readonly done: number;
  readonly total: number;
}) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.INLINE_GLYPH);

  return (
    <View style={[styles.line, { gap: GLYPH_GAP.COMPACT }]}>
      <ProgressRing share={total > 0 ? done / total : 0} size={size} ink={colors.WORKING} />
      <RowWords size={ROLE_SIZE.TIME} ink={colors.TEXT_MUTED} lines={1} figures>
        {`${done}/${total}`}
      </RowWords>
    </View>
  );
}

export function NativeLineCounts({
  additions,
  deletions,
  size = ROLE_SIZE.TIME,
}: {
  readonly additions: number;
  readonly deletions: number;
  readonly size?: number | undefined;
}) {
  const colors = useColors();

  return (
    <View style={[styles.line, { gap: SPACE.S1 }]}>
      <RowWords size={size} ink={lineCountInk(colors, CHANGES_COUNT.ADDED)} lines={1} figures>
        {lineCount(LINE_SIGN.ADDED, additions)}
      </RowWords>
      <RowWords size={size} ink={lineCountInk(colors, CHANGES_COUNT.REMOVED)} lines={1} figures>
        {lineCount(LINE_SIGN.REMOVED, deletions)}
      </RowWords>
    </View>
  );
}

export function NativeFoldCaret({ folded }: { readonly folded: boolean }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.FOLD);

  return (
    <View style={{ transform: [{ rotate: `${folded ? FOLD_TURN.FOLDED : FOLD_TURN.OPEN}deg` }] }}>
      <NativeGlyph glyph={GLYPH.UNFOLDED} size={size} color={colors.TEXT_MUTED} />
    </View>
  );
}

export function NativeFoldCaretButton({
  open,
  label,
  onToggle,
}: {
  readonly open: boolean;
  readonly label: string;
  readonly onToggle: () => void;
}) {
  const size = useScaledSize(MARK_SIZE.FOLD);

  return (
    <Press
      onPress={() => {
        buzz(BUZZ.SELECTION);
        onToggle();
      }}
      hitSlop={Math.max(0, (PRESS_SIZE - size) / 2)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={{ text: open ? FOLD_HEARD.OPEN : FOLD_HEARD.SHUT }}
    >
      <NativeFoldCaret folded={!open} />
    </Press>
  );
}

export function NativeFoldChevron({
  fold,
  words,
}: {
  readonly fold: RowFold;
  readonly words: FoldWords;
}) {
  const colors = useColors();
  const lead = useScaledSize(MARK_SIZE.LEAD);
  const glyph = useScaledSize(MARK_SIZE.SMALL_GLYPH);

  return (
    <Press
      onPress={() => {
        buzz(BUZZ.SELECTION);
        fold.onToggle();
      }}
      hitSlop={Math.max(0, (PRESS_SIZE - lead) / 2)}
      accessibilityRole="button"
      accessibilityLabel={fold.open ? words.hide : words.show}
      style={[styles.centered, { width: lead, height: lead }]}
    >
      <NativeGlyph
        glyph={fold.open ? GLYPH.UNFOLDED : GLYPH.FOLDED}
        size={glyph}
        color={colors.TEXT_MUTED}
      />
    </Press>
  );
}

export function NativeStatusRing({
  status,
  menu,
  size,
  width,
}: {
  readonly status: Parameters<typeof NativeTaskStatusMark>[0]["status"];
  readonly menu: RowSubmenu | undefined;
  readonly size: number;
  readonly width: number;
}) {
  const lead = useScaledSize(width);
  const reach = Math.max(0, (PRESS_SIZE - lead) / 2);
  const mark = <NativeTaskStatusMark status={status} size={size} />;

  if (menu === undefined) return mark;

  return (
    <MenuButton label={STATUS_WORD} groups={submenuGroups(menu)} style={{ margin: -reach }}>
      <View style={[styles.centered, { width: lead + reach * 2, height: lead + reach * 2 }]}>
        {mark}
      </View>
    </MenuButton>
  );
}

export function NativeAssetMark({
  asset,
  size,
}: {
  readonly asset: IntegrationMarkAsset;
  readonly size: number;
}) {
  const colors = useColors();

  return (
    <Image
      source={{ uri: asset }}
      resizeMode="contain"
      style={{
        width: size,
        height: size,
        tintColor: TEMPLATE_MARK_ASSETS.has(asset) ? colors.TEXT : undefined,
      }}
      accessibilityElementsHidden
    />
  );
}

export function NativeGoesMark({ goes }: { readonly goes: PushRowGoes }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.CHEVRON);

  return <NativeGlyph glyph={goes} size={size} color={colors.TEXT_MUTED} weight="semibold" />;
}
