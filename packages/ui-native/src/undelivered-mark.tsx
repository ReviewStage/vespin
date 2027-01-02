import { HStack, Image, Menu, Section, Spacer, Button as SwiftUIButton } from "@expo/ui/swift-ui";
import {
  accessibilityElement,
  accessibilityHidden,
  accessibilityLabel,
  foregroundStyle,
  lineLimit,
} from "@expo/ui/swift-ui/modifiers";
import { UNDELIVERED_WORDS } from "@repo/features/inbox-undelivered";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { RedWordsBacking } from "./chat-background.js";
import { font } from "./font.js";
import { GLYPH, glyphImage, glyphSymbol } from "./glyph.js";
import { glyphBox } from "./glyph-box-model.js";
import { actContent } from "./glyph-label.js";
import { heldItem, useMessageActsHere } from "./held-menu.js";
import { MenuButton } from "./menu-button.js";
import { NativeText } from "./native-text.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE, TYPE_ROLE } from "./tokens/type.js";
import { type UndeliveredLine, undeliveredMenu } from "./undelivered-menu-model.js";

const DELETE_ROLE = "destructive" as const;

const UNDELIVERED_ID = "undelivered-mark";

const styles = StyleSheet.create({
  label: { flexDirection: "row", alignItems: "center", gap: GLYPH_GAP.COMPACT },
  words: { flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE, fontWeight: "500" },
  reply: { flexDirection: "row", alignItems: "center", gap: SPACE_OFF_GRID.S2_5 },
  stackedReply: { alignItems: "flex-start", gap: SPACE_OFF_GRID.S2_5 },
  replyWords: { flexGrow: 1, flexShrink: 1, fontSize: ROLE_SIZE.ROW_LINE },
});

function undeliveredWords(
  newThread: boolean,
  status: string = UNDELIVERED_WORDS.NOT_DELIVERED,
): string {
  return newThread ? `${UNDELIVERED_WORDS.NEW_THREAD} · ${status}` : status;
}

function undeliveredHeard(line: UndeliveredLine): string {
  const words = undeliveredWords(line.newThread);

  return line.why === "" ? words : `${words}. ${line.why}`;
}

function UndeliveredStatusLabel({
  newThread,
  status,
}: {
  readonly newThread: boolean;
  readonly status: string | undefined;
}) {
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
        {undeliveredWords(newThread, status)}
      </Text>
    </HStack>
  );
}

export function NativeUndeliveredStatus({
  newThread,
  status,
}: {
  readonly newThread: boolean;
  readonly status?: string | undefined;
}) {
  const colors = useColors();

  return (
    <RedWordsBacking>
      <View style={styles.label}>
        <SymbolView
          name={glyphSymbol(GLYPH.FAILED)}
          size={glyphBox(GLYPH.FAILED, MARK_SIZE.INLINE_GLYPH)}
          tintColor={colors.DANGER}
          accessibilityElementsHidden
        />
        <NativeText style={[styles.words, { color: colors.DANGER_TEXT }]}>
          {undeliveredWords(newThread, status)}
        </NativeText>
      </View>
    </RedWordsBacking>
  );
}

export function NativeUndeliveredMark({ line }: { readonly line: UndeliveredLine }) {
  const heard = undeliveredHeard(line);
  const groups = undeliveredMenu(line, useMessageActsHere());
  const label = <NativeUndeliveredStatus newThread={line.newThread} />;

  if (groups.length === 0)
    return (
      <View accessible accessibilityLabel={heard}>
        {label}
      </View>
    );

  return (
    <MenuButton
      label={heard}
      title={line.why === "" ? undefined : line.why}
      groups={groups.map((group) => group.map(heldItem))}
      testId={UNDELIVERED_ID}
    >
      {label}
    </MenuButton>
  );
}

export function UndeliveredMark({ line }: { readonly line: UndeliveredLine }) {
  const groups = undeliveredMenu(line, useMessageActsHere());
  const label = <UndeliveredStatusLabel newThread={line.newThread} status={undefined} />;
  const spoken = accessibilityLabel(undeliveredHeard(line));

  if (groups.length === 0) {
    return <HStack modifiers={[accessibilityElement("ignore"), spoken]}>{label}</HStack>;
  }

  return (
    <Menu label={label} modifiers={[spoken]}>
      {groups.map((group, index) => (
        <Section
          key={group[0]?.label}
          {...(index > 0 || line.why === "" ? undefined : { title: line.why })}
        >
          {group.map((act) => (
            <SwiftUIButton
              key={act.label}
              {...actContent(act.label, act.symbol)}
              {...(act.destructive === true ? { role: DELETE_ROLE } : undefined)}
              onPress={act.onPress}
            />
          ))}
        </Section>
      ))}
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

export function NativeUndeliveredReply({
  words,
  line,
}: {
  readonly words: string;
  readonly line: UndeliveredLine;
}) {
  const colors = useColors();
  const stacked = useAccessibilitySize();

  return (
    <View style={stacked ? styles.stackedReply : styles.reply}>
      <NativeText
        dynamicTypeRamp={TYPE_ROLE.ROW_LINE}
        numberOfLines={stacked ? undefined : 1}
        style={[styles.replyWords, { color: colors.TEXT_MUTED }]}
      >
        {words}
      </NativeText>
      <NativeUndeliveredMark line={line} />
    </View>
  );
}
