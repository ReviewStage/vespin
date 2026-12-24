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
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { actContent } from "./glyph-label.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const DELETE_ROLE = "destructive";

export type UndeliveredLine = {
  readonly why: string;
  readonly newThread: boolean;
  readonly onRetry?: (() => void) | undefined;
  readonly onEdit?: (() => void) | undefined;
  readonly onDelete?: (() => void) | undefined;
};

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
  const words = line.newThread
    ? `${UNDELIVERED_WORDS.NEW_THREAD} · ${UNDELIVERED_WORDS.NOT_DELIVERED}`
    : UNDELIVERED_WORDS.NOT_DELIVERED;

  const label = <UndeliveredStatusLabel newThread={line.newThread} />;
  const spoken = accessibilityLabel(line.why === "" ? words : `${words}. ${line.why}`);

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
