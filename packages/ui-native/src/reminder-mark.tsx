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
import { LATER_WORDS } from "@repo/features/later-words";
import { dueText } from "@repo/features/time-format";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage, glyphSymbol } from "./glyph.js";
import { useMinuteWhile, useToday } from "./minute.js";
import { NativeText } from "./native-text.js";
import { Press } from "./press.js";
import { Text } from "./text.js";
import { type BrandColors, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, PRESS_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE, TYPE_ROLE } from "./tokens/type.js";

export const MESSAGE_MARK_LOOK = {
  DUE: "due",
  UPCOMING: "upcoming",
  SAVED: "saved",
} as const;

export type MessageMarkLook = (typeof MESSAGE_MARK_LOOK)[keyof typeof MESSAGE_MARK_LOOK];

export interface MessageReminded {
  readonly at?: number | undefined;
  readonly onRemove?: (() => void) | undefined;
  readonly look?: MessageMarkLook | undefined;
}

export function messageMarkDue(reminded: MessageReminded | undefined): boolean {
  return (
    reminded !== undefined && (reminded.look ?? MESSAGE_MARK_LOOK.DUE) === MESSAGE_MARK_LOOK.DUE
  );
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

const MARK_SAYS = {
  [MESSAGE_MARK_LOOK.DUE]: { words: REMIND_WORDS.DUE, glyph: GLYPH.TIME, timed: true },
  [MESSAGE_MARK_LOOK.UPCOMING]: { words: REMIND_WORDS.DUE, glyph: GLYPH.TIME, timed: true },
  [MESSAGE_MARK_LOOK.SAVED]: { words: LATER_WORDS.SAVED, glyph: GLYPH.SAVED, timed: false },
} as const satisfies Record<
  MessageMarkLook,
  { readonly words: string; readonly glyph: Glyph; readonly timed: boolean }
>;

function markTime(at: number | undefined, look: MessageMarkLook): number | undefined {
  return MARK_SAYS[look].timed ? at : undefined;
}

function markHeard(at: number | undefined, now: number, look: MessageMarkLook): string {
  const time = markTime(at, look);
  const { words } = MARK_SAYS[look];

  return time === undefined ? words : `${words} ${dueText(time, now)}`;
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
  look = MESSAGE_MARK_LOOK.DUE,
  onRemove,
}: {
  readonly at?: number | undefined;
  readonly onRemove?: (() => void) | undefined;
  readonly now?: number | undefined;
  readonly tone?: ReminderMarkTone | undefined;
  readonly look?: MessageMarkLook | undefined;
}) {
  const colors = useColors();
  const moment = now ?? Date.now();
  const ink = markInk(colors, tone);
  const clock = useScaledSize(MARK_SIZE.INLINE_GLYPH);
  const time = markTime(at, look);

  const mark = (
    <HStack
      spacing={GLYPH_GAP.COMPACT}
      modifiers={[accessibilityElement("ignore"), accessibilityLabel(markHeard(at, moment, look))]}
    >
      <Image {...glyphImage(MARK_SAYS[look].glyph)} size={clock} color={ink} />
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
          {MARK_SAYS[look].words}
        </Text>
        {time === undefined ? null : `${SEPARATOR}${dueText(time, moment)}`}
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
  look = MESSAGE_MARK_LOOK.DUE,
  onRemove,
}: {
  readonly at?: number | undefined;
  readonly now?: number | undefined;
  readonly look?: MessageMarkLook | undefined;
  readonly onRemove?: (() => void) | undefined;
}) {
  const colors = useColors();
  const size = useScaledSize(ROLE_SIZE.TIME);
  const moment = now ?? Date.now();
  const time = markTime(at, look);
  const { words } = MARK_SAYS[look];

  return (
    <View style={styles.mark}>
      <View style={styles.mark} accessible accessibilityLabel={markHeard(at, moment, look)}>
        <SymbolView
          name={glyphSymbol(MARK_SAYS[look].glyph)}
          size={size}
          tintColor={colors.TEXT_MUTED}
          accessibilityElementsHidden
        />
        <NativeText style={{ fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED }}>
          {time === undefined ? words : `${words}${SEPARATOR}${dueText(time, moment)}`}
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
