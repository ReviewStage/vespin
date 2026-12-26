import { HStack, Image, Menu, Section, Spacer, Button as SwiftUIButton } from "@expo/ui/swift-ui";
import {
  accessibilityElement,
  accessibilityHidden,
  accessibilityLabel,
  foregroundStyle,
  lineLimit,
} from "@expo/ui/swift-ui/modifiers";
import { UNDELIVERED_WORDS } from "@repo/features/inbox-undelivered";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { actContent } from "./glyph-label.js";
import { useMessageActsHere } from "./held-menu.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { type UndeliveredLine, undeliveredMenu } from "./undelivered-menu-model.js";

const DELETE_ROLE = "destructive" as const;

export function UndeliveredStatusLabel({ newThread }: { readonly newThread: boolean }) {
  const colors = useColors();

  const words = newThread
    ? `${UNDELIVERED_WORDS.NEW_THREAD} · ${UNDELIVERED_WORDS.NOT_DELIVERED}`
    : UNDELIVERED_WORDS.NOT_DELIVERED;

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
        {words}
      </Text>
    </HStack>
  );
}

export function UndeliveredMark({ line }: { readonly line: UndeliveredLine }) {
  const groups = undeliveredMenu(line, useMessageActsHere());

  const words = line.newThread
    ? `${UNDELIVERED_WORDS.NEW_THREAD} · ${UNDELIVERED_WORDS.NOT_DELIVERED}`
    : UNDELIVERED_WORDS.NOT_DELIVERED;

  const label = <UndeliveredStatusLabel newThread={line.newThread} />;
  const spoken = accessibilityLabel(line.why === "" ? words : `${words}. ${line.why}`);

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
