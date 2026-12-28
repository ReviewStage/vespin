import type { UsageHold } from "@repo/features/agent-status";
import { GLYPH_STATE, GLYPH_STATE_WORDS } from "@repo/features/glyph-state";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import { PENDING_WORD } from "@repo/features/pending-review";
import {
  TASK_PRIORITY_WORDS,
  TASK_STATUS_TONE,
  TASK_STATUS_WORDS,
} from "@repo/features/task-standing-words";
import type { TaskPriority, TaskStatus } from "@repo/features/task-wire";
import { distanceText, dueText, sinceText } from "@repo/features/time-format";
import { StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { GLYPH } from "./glyph.js";
import { useAgeWhile, useMinute, useMinuteWhile, useToday } from "./minute.js";
import { NativeGlyph } from "./native-glyph.js";
import { NativeText } from "./native-text.js";
import { ReplayPrivate } from "./replay-private.js";
import {
  PRIORITY_MARK_SYMBOL,
  PRIORITY_MARK_TONE,
  priorityMarkUnder,
  STATUS_MARK_SYMBOL,
} from "./status-mark-model.js";
import { toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, RADIUS, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const UNREAD_WORDS = "Unread";

const WEEKDAY_AHEAD_MS = 7 * 24 * 60 * 60 * 1000;

const styles = StyleSheet.create({
  time: { flexShrink: 0, fontSize: ROLE_SIZE.TIME, fontVariant: ["tabular-nums"] },
  under: { position: "absolute" },
  timed: { flexShrink: 0, flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.COMPACT },
  tag: { paddingHorizontal: SPACE.S1, borderRadius: RADIUS.S, overflow: "hidden" },
  tagWords: { fontSize: ROLE_SIZE.TIME, fontWeight: "500" },
  problem: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.COMPACT },
  problemWords: { flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE },
});

export function NativeRowTime({ at }: { readonly at: number }) {
  const colors = useColors();
  useAgeWhile(at, true);

  return (
    <NativeText numberOfLines={1} style={[styles.time, { color: colors.TEXT_MUTED }]}>
      {sinceText(at, Date.now())}
    </NativeText>
  );
}

export function NativeRowDue({ at }: { readonly at: number }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.SMALL_GLYPH);
  useToday();
  useMinuteWhile(at - Date.now() >= WEEKDAY_AHEAD_MS);
  const words = dueText(at, Date.now());

  return (
    <View accessible accessibilityLabel={`${REMIND_WORDS.DUE} ${words}`} style={styles.timed}>
      <NativeGlyph glyph={GLYPH.TIME} size={size} color={colors.ACCENT_TEXT} />
      <NativeText numberOfLines={1} style={[styles.time, { color: colors.ACCENT_TEXT }]}>
        {words}
      </NativeText>
    </View>
  );
}

export function NativeUsageHoldMark({ hold }: { readonly hold: UsageHold }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.SMALL_GLYPH);
  const now = useMinute();

  return (
    <View style={styles.timed}>
      <NativeGlyph glyph={GLYPH.TIME} size={size} color={colors.ATTENTION} />
      <NativeText numberOfLines={1} style={[styles.time, { color: colors.TEXT_MUTED }]}>
        {distanceText(Math.max(0, hold.resetsAt - now))}
      </NativeText>
    </View>
  );
}

export function NativeUnreadDot({ unread }: { readonly unread: boolean }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.UNREAD);

  if (!unread) return null;

  return (
    <View
      accessible
      accessibilityLabel={UNREAD_WORDS}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.ACCENT }}
    />
  );
}

export function NativePrivateMark() {
  const colors = useColors();
  const size = useScaledSize(ROLE_SIZE.TIME);

  return (
    <ReplayPrivate>
      <NativeGlyph glyph={GLYPH.PRIVATE} size={size} color={colors.TEXT_MUTED} />
    </ReplayPrivate>
  );
}

export function NativeFailedMark() {
  const colors = useColors();
  const size = useScaledSize(ROLE_SIZE.TIME);

  return (
    <View accessible accessibilityLabel={GLYPH_STATE_WORDS[GLYPH_STATE.FAILED]}>
      <NativeGlyph glyph={GLYPH.FAILED} size={size} color={colors.DANGER} />
    </View>
  );
}

export function NativeTaskStatusMark({
  status,
  size: given = MARK_SIZE.GLYPH,
}: {
  readonly status: TaskStatus;
  readonly size?: number | undefined;
}) {
  const colors = useColors();
  const size = useScaledSize(given);

  return (
    <View accessible accessibilityLabel={TASK_STATUS_WORDS[status]}>
      <NativeGlyph
        glyph={STATUS_MARK_SYMBOL[status]}
        size={size}
        color={toneColor(colors, TASK_STATUS_TONE[status])}
      />
    </View>
  );
}

export function NativePriorityMark({ priority }: { readonly priority: TaskPriority }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);
  const ink = toneColor(colors, PRIORITY_MARK_TONE[priority]);
  const under = priorityMarkUnder(priority);

  return (
    <View accessible accessibilityLabel={TASK_PRIORITY_WORDS[priority]}>
      {under === undefined ? null : (
        <View style={[styles.under, { opacity: under.opacity }]}>
          <NativeGlyph glyph={under.glyph} size={size} color={ink} />
        </View>
      )}
      <NativeGlyph glyph={PRIORITY_MARK_SYMBOL[priority]} size={size} color={ink} />
    </View>
  );
}

export function NativePendingTag() {
  const colors = useColors();

  return (
    <View style={[styles.tag, { backgroundColor: colors.FILL_STRONG }]}>
      <NativeText numberOfLines={1} style={[styles.tagWords, { color: colors.TEXT_MUTED }]}>
        {PENDING_WORD}
      </NativeText>
    </View>
  );
}

export function NativeProblemLine({ text }: { readonly text: string }) {
  const colors = useColors();
  const size = useScaledSize(ROLE_SIZE.ROW_LINE);

  return (
    <View style={styles.problem}>
      <NativeGlyph glyph={GLYPH.FAILED} size={size} color={colors.ATTENTION} />
      <NativeText style={[styles.problemWords, { color: colors.TEXT_MUTED }]}>{text}</NativeText>
    </View>
  );
}
