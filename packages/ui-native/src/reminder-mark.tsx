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
import { GLYPH_GAP, MARK_SIZE, PRESS_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE, TYPE_ROLE } from "./tokens/type.js";

export interface MessageReminded {
  readonly at?: number | undefined;
  readonly onRemove?: (() => void) | undefined;
}

export const REMINDER_MARK_TONE = {
  MUTED: "muted",
  ATTENTION: "attention",
} as const;

export type ReminderMarkTone = (typeof REMINDER_MARK_TONE)[keyof typeof REMINDER_MARK_TONE];

const WEEKDAY_AHEAD_MS = 7 * 24 * 60 * 60 * 1000;

const SEPARATOR = " · ";

function markInk(colors: BrandColors, tone: ReminderMarkTone): string {
  return tone === REMINDER_MARK_TONE.ATTENTION ? colors.ATTENTION : colors.TEXT_MUTED;
}

function markHeard(at: number | undefined, now: number): string {
  return at === undefined ? REMIND_WORDS.DUE : `${REMIND_WORDS.DUE} ${dueText(at, now)}`;
}

function RemoveReminder({ onRemove }: { readonly onRemove: () => void }) {
  const colors = useColors();

  return (
    <SwiftUIButton
      onPress={onRemove}
      modifiers={[buttonStyle("plain"), accessibilityLabel(REMIND_WORDS.REMOVE)]}
    >
      <Image
        {...glyphImage(GLYPH.CLOSE)}
        size={MARK_SIZE.INLINE_GLYPH}
        color={colors.TEXT_MUTED}
        modifiers={[
          frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      />
    </SwiftUIButton>
  );
}

export function ReminderMark({
  at,
  now,
  tone = REMINDER_MARK_TONE.MUTED,
  onRemove,
}: {
  readonly at?: number | undefined;
  readonly onRemove?: (() => void) | undefined;
  readonly now?: number | undefined;
  readonly tone?: ReminderMarkTone | undefined;
}) {
  const colors = useColors();
  const moment = now ?? Date.now();
  const ink = markInk(colors, tone);
  const clock = useScaledSize(MARK_SIZE.INLINE_GLYPH);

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

  return (
    <HStack spacing={0}>
      {mark}
      <HStack modifiers={[frame({ height: MARK_SIZE.GLYPH })]}>
        <RemoveReminder onRemove={onRemove} />
      </HStack>
    </HStack>
  );
}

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

export function ReminderDue({
  at,
  now,
}: {
  readonly at: number;
  readonly now?: number | undefined;
}) {
  const colors = useColors();
  useToday();
  useMinuteWhile(now === undefined && at - Date.now() >= WEEKDAY_AHEAD_MS);
  const words = dueText(at, now ?? Date.now());
  const clock = useScaledSize(MARK_SIZE.SMALL_GLYPH);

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
  mark: { flexDirection: "row", alignItems: "center", gap: SPACE.S1 },
});
