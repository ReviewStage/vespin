import { HStack, Image, Menu, Section, Spacer, Button as SwiftUIButton } from "@expo/ui/swift-ui";
import {
  accessibilityElement,
  accessibilityHidden,
  accessibilityLabel,
  foregroundStyle,
  lineLimit,
} from "@expo/ui/swift-ui/modifiers";
import { UNDELIVERED_WORDS } from "@repo/features/inbox-undelivered";
import { VERB } from "@repo/features/words";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { font } from "./font.js";
import { GLYPH, glyphImage, glyphSymbol } from "./glyph.js";
import { glyphBox } from "./glyph-box-model.js";
import { actContent } from "./glyph-label.js";
import { MenuButton } from "./menu-button.js";
import { NativeText } from "./native-text.js";
import { type LongPressGroup, ROW_ACTION_TONE } from "./row-menu-model.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE, TYPE_ROLE } from "./tokens/type.js";

const DELETE_ROLE = "destructive";

const UNDELIVERED_ID = "undelivered-mark";

const styles = StyleSheet.create({
  label: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.COMPACT },
  words: { fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "500" },
});

function undeliveredWords(newThread: boolean): string {
  return newThread
    ? `${UNDELIVERED_WORDS.NEW_THREAD} · ${UNDELIVERED_WORDS.NOT_DELIVERED}`
    : UNDELIVERED_WORDS.NOT_DELIVERED;
}

function undeliveredHeard(line: UndeliveredLine): string {
  const words = undeliveredWords(line.newThread);

  return line.why === "" ? words : `${words}. ${line.why}`;
}

export type UndeliveredLine = {
  readonly why: string;
  readonly newThread: boolean;
  readonly onRetry?: (() => void) | undefined;
  readonly onEdit?: (() => void) | undefined;
  readonly onDelete?: (() => void) | undefined;
};

export function UndeliveredStatusLabel({ newThread }: { readonly newThread: boolean }) {
  const colors = useColors();

  return (
    <HStack spacing={GLYPH_GAP.COMPACT}>
      <Image
        {...glyphImage(GLYPH.FAILED)}
        size={MARK_SIZE.INLINE_GLYPH}
        color={colors.DANGER}
        modifiers={[accessibilityHidden(true)]}
      />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
          foregroundStyle(colors.DANGER_TEXT),
        ]}
      >
        {undeliveredWords(newThread)}
      </Text>
    </HStack>
  );
}

function undeliveredActs(line: UndeliveredLine): readonly LongPressGroup[] {
  return [
    [
      ...(line.onRetry === undefined
        ? []
        : [
            {
              label: VERB.TRY_AGAIN,
              symbol: GLYPH.RETRY,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: line.onRetry,
            },
          ]),
      ...(line.onEdit === undefined
        ? []
        : [
            {
              label: UNDELIVERED_WORDS.EDIT,
              symbol: GLYPH.EDIT_MESSAGE,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: line.onEdit,
            },
          ]),
    ],
    line.onDelete === undefined
      ? []
      : [
          {
            label: UNDELIVERED_WORDS.DELETE,
            symbol: GLYPH.DELETE,
            tone: ROW_ACTION_TONE.DESTRUCTIVE,
            onPress: line.onDelete,
          },
        ],
  ];
}

export function NativeUndeliveredMark({ line }: { readonly line: UndeliveredLine }) {
  const colors = useColors();
  const heard = undeliveredHeard(line);
  const groups = undeliveredActs(line);

  const label = (
    <View style={styles.label}>
      <SymbolView
        name={glyphSymbol(GLYPH.FAILED)}
        size={glyphBox(GLYPH.FAILED, MARK_SIZE.INLINE_GLYPH)}
        tintColor={colors.DANGER}
        accessibilityElementsHidden
      />
      <NativeText style={[styles.words, { color: colors.DANGER_TEXT }]}>
        {undeliveredWords(line.newThread)}
      </NativeText>
    </View>
  );

  if (groups.every((group) => group.length === 0))
    return (
      <View accessible accessibilityLabel={heard}>
        {label}
      </View>
    );

  return (
    <MenuButton
      label={heard}
      title={line.why === "" ? undefined : line.why}
      groups={groups}
      testId={UNDELIVERED_ID}
    >
      {label}
    </MenuButton>
  );
}

export function UndeliveredMark({ line }: { readonly line: UndeliveredLine }) {
  const label = <UndeliveredStatusLabel newThread={line.newThread} />;
  const spoken = accessibilityLabel(undeliveredHeard(line));

  if (line.onRetry === undefined && line.onEdit === undefined && line.onDelete === undefined) {
    return <HStack modifiers={[accessibilityElement("ignore"), spoken]}>{label}</HStack>;
  }

  return (
    <Menu label={label} modifiers={[spoken]}>
      <Section {...(line.why === "" ? undefined : { title: line.why })}>
        {line.onRetry === undefined ? null : (
          <SwiftUIButton {...actContent(VERB.TRY_AGAIN, GLYPH.RETRY)} onPress={line.onRetry} />
        )}
        {line.onEdit === undefined ? null : (
          <SwiftUIButton
            {...actContent(UNDELIVERED_WORDS.EDIT, GLYPH.EDIT_MESSAGE)}
            onPress={line.onEdit}
          />
        )}
      </Section>
      {line.onDelete === undefined ? null : (
        <SwiftUIButton
          {...actContent(UNDELIVERED_WORDS.DELETE, GLYPH.DELETE)}
          role={DELETE_ROLE}
          onPress={line.onDelete}
        />
      )}
    </Menu>
  );
}

export function UndeliveredReply({
  words,
  line,
}: {
  readonly words: string;
  readonly line: UndeliveredLine;
}) {
  const colors = useColors();

  return (
    <HStack spacing={SPACE_OFF_GRID.S2_5}>
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE }),
          foregroundStyle(colors.TEXT_MUTED),
          lineLimit(1),
        ]}
      >
        {words}
      </Text>
      <Spacer />
      <UndeliveredMark line={line} />
    </HStack>
  );
}
