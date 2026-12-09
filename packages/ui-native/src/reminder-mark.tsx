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
import { LATER_SECTION_LABEL } from "@repo/features/later-list-words";
import { LATER_FILTER } from "@repo/features/later-model";
import { LATER_WORDS } from "@repo/features/later-words";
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

export const MESSAGE_MARK_LOOK = {
  REMINDER: "reminder",
  DUE: "due",
  UPCOMING: "upcoming",
  SET_ASIDE: "set-aside",
} as const;

export type MessageMarkLook = (typeof MESSAGE_MARK_LOOK)[keyof typeof MESSAGE_MARK_LOOK];

export interface MessageReminded {
  readonly at?: number | undefined;
  readonly onRemove?: (() => void) | undefined;
  readonly look?: MessageMarkLook | undefined;
}

export function messageMarkDue(reminded: MessageReminded | undefined): boolean {
  return reminded?.look === MESSAGE_MARK_LOOK.DUE;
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

const LATER_AT = `${LATER_WORDS.LATER}:`;

const MARK_SAYS = {
  [MESSAGE_MARK_LOOK.REMINDER]: {
    words: REMIND_WORDS.DUE,
    joiner: SEPARATOR,
    timed: true,
    remove: REMIND_WORDS.REMOVE,
  },
  [MESSAGE_MARK_LOOK.DUE]: {
    words: LATER_WORDS.LATER,
    joiner: SEPARATOR,
    timed: false,
    remove: LATER_WORDS.REMOVE,
  },
  [MESSAGE_MARK_LOOK.UPCOMING]: {
    words: LATER_AT,
    joiner: " ",
    timed: true,
    remove: LATER_WORDS.REMOVE,
  },
  [MESSAGE_MARK_LOOK.SET_ASIDE]: {
    words: LATER_WORDS.LATER,
    joiner: SEPARATOR,
    timed: false,
    remove: LATER_WORDS.REMOVE,
  },
} as const satisfies Record<
  MessageMarkLook,
  {
    readonly words: string;
    readonly joiner: string;
    readonly timed: boolean;
    readonly remove: string;
  }
>;

function markTime(at: number | undefined, look: MessageMarkLook): number | undefined {
  return MARK_SAYS[look].timed ? at : undefined;
}

function markWords(at: number | undefined, now: number, look: MessageMarkLook): string {
  const time = markTime(at, look);
  const { words, joiner } = MARK_SAYS[look];

  return time === undefined ? words : `${words}${joiner}${dueText(time, now)}`;
}

function markHeard(at: number | undefined, now: number, look: MessageMarkLook): string {
  if (look === MESSAGE_MARK_LOOK.SET_ASIDE)
    return `${LATER_WORDS.LATER}${SEPARATOR}${LATER_SECTION_LABEL[LATER_FILTER.NO_REMINDER]}`;

  if (look === MESSAGE_MARK_LOOK.DUE && at !== undefined)
    return `${LATER_WORDS.LATER}${SEPARATOR}${dueText(at, now)}`;

  if (look === MESSAGE_MARK_LOOK.REMINDER && at !== undefined)
    return `${REMIND_WORDS.DUE} ${dueText(at, now)}`;

  return markWords(at, now, look);
}

function lookTone(look: MessageMarkLook): ReminderMarkTone {
  return look === MESSAGE_MARK_LOOK.DUE ? REMINDER_MARK_TONE.ATTENTION : REMINDER_MARK_TONE.MUTED;
}

function RemoveReminder({
  onRemove,
  label,
}: {
  readonly onRemove: () => void;
  readonly label: string;
}) {
  const colors = useColors();

  return (
    <SwiftUIButton onPress={onRemove} modifiers={[buttonStyle("plain"), accessibilityLabel(label)]}>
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
  tone,
  look = MESSAGE_MARK_LOOK.REMINDER,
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
  const toned = tone ?? lookTone(look);
  const ink = markInk(colors, toned);
  const clock = useScaledSize(MARK_SIZE.INLINE_GLYPH);
  const time = markTime(at, look);

  const mark = (
    <HStack
      spacing={GLYPH_GAP.COMPACT}
      modifiers={[accessibilityElement("ignore"), accessibilityLabel(markHeard(at, moment, look))]}
    >
      <Image {...glyphImage(GLYPH.TIME)} size={clock} color={ink} />
      <Text modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}>
        <Text
          modifiers={[
            font({
              textStyle: TYPE_ROLE.TIME,
              weight: toned === REMINDER_MARK_TONE.ATTENTION ? "semibold" : "regular",
            }),
            foregroundStyle(ink),
          ]}
        >
          {MARK_SAYS[look].words}
        </Text>
        {time === undefined ? null : `${MARK_SAYS[look].joiner}${dueText(time, moment)}`}
      </Text>
    </HStack>
  );

  if (onRemove === undefined) return mark;

  return (
    <HStack spacing={0}>
      {mark}
      <HStack modifiers={[frame({ height: MARK_SIZE.GLYPH })]}>
        <RemoveReminder onRemove={onRemove} label={MARK_SAYS[look].remove} />
      </HStack>
    </HStack>
  );
}

export function NativeReminderMark({
  at,
  now,
  look = MESSAGE_MARK_LOOK.REMINDER,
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
  const words = markWords(at, moment, look);
  const ink = markInk(colors, lookTone(look));

  return (
    <View style={styles.mark}>
      <View style={styles.mark} accessible accessibilityLabel={markHeard(at, moment, look)}>
        <SymbolView
          name={glyphSymbol(GLYPH.TIME)}
          size={size}
          tintColor={ink}
          accessibilityElementsHidden
        />
        <NativeText style={{ fontSize: ROLE_SIZE.TIME, color: ink }}>{words}</NativeText>
      </View>
      {onRemove === undefined ? null : (
        <Press
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel={MARK_SAYS[look].remove}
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
