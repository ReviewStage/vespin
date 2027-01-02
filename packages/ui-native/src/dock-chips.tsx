import { Button, HStack, Image, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  accessibilityHint,
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityValue,
  buttonStyle,
  fixedSize,
  foregroundStyle,
  frame,
  lineLimit,
  padding,
  resizable,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { type ReactNode, useLayoutEffect } from "react";
import { useScaledSize } from "./accessibility.js";
import { type DockAsk, useDockAsk, useDockLatest, useTellRowStands } from "./dock-latest.js";
import { latestSeats } from "./dock-latest-model.js";
import { FadingScroll } from "./fading-scroll.js";
import { font } from "./font.js";
import { BAR_MARGIN, DECK_BAR_MARGIN, DockedRow } from "./glass-bar.js";
import { type Glyph, glyphImage, type MarkLook } from "./glyph.js";
import { JumpToLatest } from "./jump-to-latest.js";
import { FOLD_HEARD } from "./row-look.js";
import { Text } from "./text.js";
import { type StatusTone, toneColor, useColors } from "./tokens/colors.js";
import { GLASS_SHADOW_ROOM, GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const IN_USE_HEARD = "In use";

const FILE_ADDRESS = "file://";

const ROW_GAP = SPACE.S2;

const ASK_HINT = "Scrolls to the open ask";

const ASK_CHIP_ID = "dock-ask";

export type DockChip = {
  readonly id: string;
  readonly glyph: Glyph;
  readonly tone?: StatusTone | undefined;
  readonly icon?: string | undefined;
  readonly words: string;
  readonly active?: boolean | undefined;
  readonly after?: MarkLook | undefined;
  readonly heard?: string | undefined;
  readonly waiting?: number | undefined;
  readonly hint: string;
  readonly open?: boolean | undefined;
  readonly testId?: string | undefined;
  readonly onPress: () => void;
};

function Capsule({ chip }: { readonly chip: DockChip }) {
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);
  const waiting = chip.waiting ?? 0;
  const opens = chip.open !== undefined;
  const heard = chip.heard ?? chip.words;

  return (
    <Button
      onPress={chip.onPress}
      modifiers={[
        buttonStyle(chip.open === true ? "glassProminent" : "glass"),
        tint(chip.open === true ? colors.WELL : colors.TEXT),
        accessibilityLabel(waiting > 0 ? `${heard}, ${waiting} waiting` : heard),
        ...(chip.active === true ? [accessibilityValue(IN_USE_HEARD)] : []),
        ...(opens
          ? [accessibilityValue(chip.open === true ? FOLD_HEARD.OPEN : FOLD_HEARD.SHUT)]
          : []),
        accessibilityHint(chip.hint),
        ...(chip.testId === undefined ? [] : [accessibilityIdentifier(chip.testId)]),
      ]}
    >
      <HStack spacing={GLYPH_GAP.REGULAR}>
        {chip.icon?.startsWith(FILE_ADDRESS) === true ? (
          <Image
            uiImage={chip.icon}
            modifiers={[resizable(), frame({ width: glyph, height: glyph }), accessibilityHidden()]}
          />
        ) : (
          <Image
            {...glyphImage(chip.glyph)}
            size={glyph}
            color={chip.tone === undefined ? colors.TEXT_MUTED : toneColor(colors, chip.tone)}
          />
        )}
        <Text
          modifiers={[
            font({
              textStyle: TYPE_ROLE.ROW_LINE,
              weight: chip.active === true ? "semibold" : "medium",
            }),
            foregroundStyle(chip.active === true ? colors.ACCENT : colors.TEXT_BODY),
            lineLimit(1),
          ]}
        >
          {chip.words}
        </Text>
        {chip.after === undefined ? null : (
          <Image
            {...glyphImage(chip.after.symbol)}
            size={glyph}
            color={toneColor(colors, chip.after.tone)}
          />
        )}
        {waiting > 0 ? (
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
              foregroundStyle(colors.ACCENT),
            ]}
          >
            {String(waiting)}
          </Text>
        ) : null}
      </HStack>
    </Button>
  );
}

function AskCapsule({ ask }: { readonly ask: DockAsk }) {
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <Button
      onPress={ask.onPress}
      modifiers={[
        buttonStyle("glass"),
        tint(colors.TEXT),
        accessibilityLabel(ask.words),
        accessibilityHint(ASK_HINT),
        accessibilityIdentifier(ASK_CHIP_ID),
      ]}
    >
      <HStack spacing={GLYPH_GAP.REGULAR}>
        <Image {...glyphImage(ask.glyph)} size={glyph} color={colors.ACCENT} />
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
            foregroundStyle(colors.ACCENT),
            lineLimit(1),
          ]}
        >
          {ask.words}
        </Text>
      </HStack>
    </Button>
  );
}

export function DockChips({
  chips,
  opened,
  inDeck = false,
}: {
  readonly chips: readonly DockChip[];
  readonly opened?: ReactNode;
  readonly inDeck?: boolean;
}) {
  const margin = inDeck ? DECK_BAR_MARGIN : BAR_MARGIN;
  const latest = useDockLatest();
  const ask = useDockAsk();
  const capsuled = chips.length > 0 || ask !== undefined;

  const tellRowStands = useTellRowStands();

  useLayoutEffect(() => {
    if (!capsuled) return;
    tellRowStands?.(true);

    return () => tellRowStands?.(false);
  }, [tellRowStands, capsuled]);

  if (!capsuled && opened === undefined) return null;

  const { inRow } = latestSeats(latest, capsuled);
  const trailing = inRow === undefined ? margin : ROW_GAP;

  const capsules = (
    <FadingScroll inset={{ leading: margin, trailing }}>
      <HStack
        spacing={ROW_GAP}
        modifiers={[
          fixedSize({ horizontal: true }),
          padding({ vertical: GLASS_SHADOW_ROOM, leading: margin, trailing }),
        ]}
      >
        {ask === undefined ? null : <AskCapsule ask={ask} />}
        {chips.map((chip) => (
          <Capsule key={chip.id} chip={chip} />
        ))}
      </HStack>
    </FadingScroll>
  );

  return (
    <VStack spacing={ROW_GAP}>
      {!capsuled ? null : (
        <HStack spacing={0}>
          {capsules}
          {inRow === undefined ? null : (
            <HStack modifiers={[padding({ vertical: GLASS_SHADOW_ROOM, trailing: margin })]}>
              <JumpToLatest onPress={inRow.onPress} />
            </HStack>
          )}
        </HStack>
      )}
      {opened === undefined ? null : (
        <VStack modifiers={[padding({ horizontal: margin })]}>{opened}</VStack>
      )}
    </VStack>
  );
}

export function useDockAbove(above: ReactNode | undefined): ReactNode | undefined {
  const ask = useDockAsk();

  return above ?? (ask === undefined ? undefined : <DockChips chips={[]} />);
}

export function LatestFoot() {
  return <DockedRow>{useDockAbove(undefined)}</DockedRow>;
}
