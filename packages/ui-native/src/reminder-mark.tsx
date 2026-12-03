// reminder-mark.tsx -- the reader's reminder as every iOS surface says it, as the panel's `ReminderMark` does: the clock and Reminder, then when it was for, in the words the Inbox's row says a reminder's time in, and the × that removes it where it can be removed from there.

import { HStack, Image, Button as SwiftUIButton } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityElement,
  accessibilityHidden,
  accessibilityLabel,
  buttonStyle,
  fixedSize,
  foregroundStyle,
  frame,
  monospacedDigit,
} from "@expo/ui/swift-ui/modifiers";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import { dueText } from "@repo/features/time-format";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { GLYPH, glyphImage, glyphSymbol } from "./glyph.js";
import { useMinuteWhile, useToday } from "./minute.js";
import { NativeText } from "./native-text.js";
import { Press } from "./press.js";
import { Text } from "./text.js";
import { type BrandColors, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, PRESS_SIZE } from "./tokens/space.js";
import { ROLE_SIZE, TYPE_ROLE } from "./tokens/type.js";

/** A reminder that came due on what it marks: when it was for, where known, and the act its × presses, which removes it, where it can be removed from there. */
export interface MessageReminded {
  readonly at?: number | undefined;
  readonly onRemove?: (() => void) | undefined;
}

/** The inks a reminder's mark stands in: the muted one over a message, copper at a card's head beside its other reasons. */
export const REMINDER_MARK_TONE = {
  MUTED: "muted",
  ATTENTION: "attention",
} as const;

export type ReminderMarkTone = (typeof REMINDER_MARK_TONE)[keyof typeof REMINDER_MARK_TONE];

/** How far ahead a reminder's day is named by its weekday rather than its date (`dueText`'s week). */
const WEEKDAY_AHEAD_MS = 7 * 24 * 60 * 60 * 1000;

/** What a time's words are joined to Reminder by, as the panel's mark joins them. */
const SEPARATOR = " · ";

/** The clock's and Reminder's ink in `tone`. */
function markInk(colors: BrandColors, tone: ReminderMarkTone): string {
  return tone === REMINDER_MARK_TONE.ATTENTION ? colors.ATTENTION : colors.TEXT_MUTED;
}

/** What the mark is heard as: Reminder, and when it was for where known. */
function markHeard(at: number | undefined, now: number): string {
  return at === undefined ? REMIND_WORDS.DUE : `${REMIND_WORDS.DUE} ${dueText(at, now)}`;
}

/** The × after a mark that removes its reminder, as an ask's × resolves the ask (`ResolvableAsk`): the system's close mark in the muted ink, drawn small while its press stands as large as Apple asks of a target, heard as Remove reminder. */
function RemoveReminder({ onRemove }: { readonly onRemove: () => void }) {
  const colors = useColors();

  return (
    <SwiftUIButton
      onPress={onRemove}
      modifiers={[buttonStyle("plain"), accessibilityLabel(REMIND_WORDS.REMOVE)]}
    >
      <Image
        {...glyphImage(GLYPH.CLOSE)}
        size={MARK_SIZE.GLYPH - 2}
        color={colors.TEXT_MUTED}
        modifiers={[
          frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      />
    </SwiftUIButton>
  );
}

/**
 * A reminder that came due, in a SwiftUI line, such as a card's head or the
 * line over a thread's message: the clock and Reminder in `tone`'s ink,
 * semibold in copper, then when it was for (`at`) after a muted separator,
 * where given, heard as one; and its × (`onRemove`), where given.
 */
export function ReminderMark({
  at,
  now,
  tone = REMINDER_MARK_TONE.MUTED,
  onRemove,
}: {
  readonly at?: number | undefined;
  /** Removes the reminder, which the × after the mark presses; none draws no ×. */
  readonly onRemove?: (() => void) | undefined;
  /** What its time counts from; now where none is given. */
  readonly now?: number | undefined;
  readonly tone?: ReminderMarkTone | undefined;
}) {
  const colors = useColors();
  const moment = now ?? Date.now();
  const ink = markInk(colors, tone);
  const clock = useScaledSize(MARK_SIZE.GLYPH - 2);

  // Note that the words are one text, so at the accessibility sizes the time wraps under Reminder rather than running past a narrow column's edge.
  const mark = (
    <HStack
      spacing={GLYPH_GAP.COMPACT}
      modifiers={[accessibilityElement("ignore"), accessibilityLabel(markHeard(at, moment))]}
    >
      <Image {...glyphImage(GLYPH.TIME)} size={clock} color={ink} />
      <Text modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}>
        <Text
          modifiers={[
            font({
              textStyle: TYPE_ROLE.TIME,
              weight: tone === REMINDER_MARK_TONE.ATTENTION ? "semibold" : "regular",
            }),
            foregroundStyle(ink),
          ]}
        >
          {REMIND_WORDS.DUE}
        </Text>
        {at === undefined ? null : `${SEPARATOR}${dueText(at, moment)}`}
      </Text>
    </HStack>
  );

  if (onRemove === undefined) return mark;

  // Note that the × is a press of its own beside the mark, which VoiceOver hears as one element, so the mark is heard and the × pressed apart; its large target overlaps the line above and below rather than growing it.
  return (
    <HStack spacing={0}>
      {mark}
      <HStack modifiers={[frame({ height: MARK_SIZE.GLYPH })]}>
        <RemoveReminder onRemove={onRemove} />
      </HStack>
    </HStack>
  );
}

/** The same mark in a React Native line, such as the one over a chat's message, the clock and Reminder muted, then when it was for, and its × (`onRemove`), where given. */
export function NativeReminderMark({
  at,
  now,
  onRemove,
}: {
  readonly at?: number | undefined;
  readonly now?: number | undefined;
  readonly onRemove?: (() => void) | undefined;
}) {
  const colors = useColors();
  const size = useScaledSize(ROLE_SIZE.TIME);
  const moment = now ?? Date.now();

  // Note that the mark is heard as one element and its × as a press of its own beside it.
  return (
    <View style={styles.mark}>
      <View style={styles.mark} accessible accessibilityLabel={markHeard(at, moment)}>
        <SymbolView
          name={glyphSymbol(GLYPH.TIME)}
          size={size}
          tintColor={colors.TEXT_MUTED}
          accessibilityElementsHidden
        />
        <NativeText style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>
          {at === undefined
            ? REMIND_WORDS.DUE
            : `${REMIND_WORDS.DUE}${SEPARATOR}${dueText(at, moment)}`}
        </NativeText>
      </View>
      {onRemove === undefined ? null : (
        <Press
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel={REMIND_WORDS.REMOVE}
          hitSlop={(PRESS_SIZE - size) / 2}
        >
          <SymbolView
            name={glyphSymbol(GLYPH.CLOSE)}
            size={size}
            tintColor={colors.TEXT_MUTED}
            accessibilityElementsHidden
          />
        </Press>
      )}
    </View>
  );
}

/** When an item put away until a reminder comes back, in its row's time's place: the clock in the accent ink and its time as a row says a moment to come, heard as a reminder. */
export function ReminderDue({
  at,
  now,
}: {
  readonly at: number;
  readonly now?: number | undefined;
}) {
  const colors = useColors();
  // Note that the words change as the day turns ("3:04 PM" today, "Mon 9:00 AM" after), so a mark given no moment draws again then rather than with each minute; and that one more than a week out turns from its date to its weekday at whatever minute it comes within the week, so until then it reads the minute too.
  useToday();
  useMinuteWhile(now === undefined && at - Date.now() >= WEEKDAY_AHEAD_MS);
  const words = dueText(at, now ?? Date.now());
  const clock = useScaledSize(MARK_SIZE.GLYPH - 4);

  return (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      <Image
        {...glyphImage(GLYPH.TIME)}
        size={clock}
        color={colors.ACCENT_TEXT}
        modifiers={[accessibilityHidden(true)]}
      />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.TIME }),
          monospacedDigit(),
          foregroundStyle(colors.ACCENT_TEXT),
          accessibilityLabel(`${REMIND_WORDS.DUE} ${words}`),
          fixedSize(),
        ]}
      >
        {words}
      </Text>
    </HStack>
  );
}

const styles = StyleSheet.create({
  mark: { flexDirection: "row", alignItems: "center", gap: 4 },
});
