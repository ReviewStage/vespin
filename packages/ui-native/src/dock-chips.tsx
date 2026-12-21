import {
  Background,
  Button,
  HStack,
  Image,
  Rectangle,
  Spacer,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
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
  hidden,
  lineLimit,
  padding,
  resizable,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import { useScaledSize } from "./accessibility.js";
import { type DockAsk, useDockAsk, useDockLatest } from "./dock-latest.js";
import { FadingScroll } from "./fading-scroll.js";
import { font } from "./font.js";
import { BAR_MARGIN, DockedRow } from "./glass-bar.js";
import { GLYPH, type Glyph, glyphImage, type MarkLook } from "./glyph.js";
import { BUZZ, buzz } from "./haptics.js";
import { NEW_ITEMS_TOWARD, NewItemsPill } from "./new-above.js";
import { Text } from "./text.js";
import { type StatusTone, toneColor, useColors } from "./tokens/colors.js";
import { GLASS_SHADOW_ROOM, GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const IN_USE_HEARD = "In use";

const OPEN_HEARD = { OPEN: "Expanded", FOLDED: "Collapsed" } as const;

const FILE_ADDRESS = "file://";

const ROW_GAP = SPACE.S2;

const BACKING_FADE = {
  OVER: SPACE.S6,
  UNDER: SPACE.S4,
  OUT: SPACE.S2,
} as const;

const JUMP_TO_LATEST = "Jump to latest";

const ASK_HINT = "Scrolls to the open ask";

const ASK_CHIP_ID = "dock-ask";

const LINE_OF_WORDS = " ";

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
          ? [accessibilityValue(chip.open === true ? OPEN_HEARD.OPEN : OPEN_HEARD.FOLDED)]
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

function JumpToLatest({ onPress }: { readonly onPress: () => void }) {
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <Button
      onPress={() => {
        buzz(BUZZ.LIGHT);
        onPress();
      }}
      modifiers={[buttonStyle("glass"), tint(colors.TEXT), accessibilityLabel(JUMP_TO_LATEST)]}
    >
      <ZStack>
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), hidden(), accessibilityHidden()]}
        >
          {LINE_OF_WORDS}
        </Text>
        <Image {...glyphImage(GLYPH.JUMP_DOWN)} size={glyph} />
      </ZStack>
    </Button>
  );
}

export function DockChips({
  chips,
  opened,
}: {
  readonly chips: readonly DockChip[];
  readonly opened?: ReactNode;
}) {
  const latest = useDockLatest();
  const ask = useDockAsk();
  const capsuled = chips.length > 0 || ask !== undefined;

  if (!capsuled && opened === undefined && latest === undefined) return null;

  const landed = latest !== undefined && latest.count > 0 ? latest : undefined;
  const atEnd = landed === undefined ? latest : undefined;

  const capsules = !capsuled ? (
    <Spacer />
  ) : (
    <FadingScroll inset={{ leading: BAR_MARGIN, trailing: atEnd === undefined ? BAR_MARGIN : 0 }}>
      <HStack
        spacing={ROW_GAP}
        modifiers={[
          fixedSize({ horizontal: true }),
          padding({
            vertical: GLASS_SHADOW_ROOM,
            leading: BAR_MARGIN,
            trailing: atEnd === undefined ? BAR_MARGIN : ROW_GAP,
          }),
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
    <ChipRowBacking>
      {landed === undefined ? null : (
        <HStack modifiers={[padding({ vertical: GLASS_SHADOW_ROOM })]}>
          <Spacer />
          <NewItemsPill
            toward={NEW_ITEMS_TOWARD.DOWN}
            count={landed.count}
            onShow={landed.onPress}
          />
          <Spacer />
        </HStack>
      )}
      {!capsuled && atEnd === undefined ? null : (
        <HStack spacing={0}>
          {capsules}
          {atEnd === undefined ? null : (
            <HStack modifiers={[padding({ vertical: GLASS_SHADOW_ROOM, trailing: BAR_MARGIN })]}>
              <JumpToLatest onPress={atEnd.onPress} />
            </HStack>
          )}
        </HStack>
      )}
      {opened === undefined ? null : (
        <VStack modifiers={[padding({ horizontal: BAR_MARGIN })]}>{opened}</VStack>
      )}
    </ChipRowBacking>
  );
}

function ChipRowBacking({ children }: { readonly children: ReactNode }) {
  const ground = useColors().GROUND;

  const fade = (from: string, to: string, height: number) => (
    <Rectangle
      modifiers={[
        frame({ height }),
        foregroundStyle({
          type: "linearGradient",
          colors: [from, to],
          startPoint: { x: 0.5, y: 0 },
          endPoint: { x: 0.5, y: 1 },
        }),
      ]}
    />
  );

  return (
    <Background>
      <VStack spacing={ROW_GAP}>{children}</VStack>
      <Background.Content>
        <VStack
          spacing={0}
          modifiers={[
            padding({ top: -BACKING_FADE.OVER, bottom: -BACKING_FADE.UNDER }),
            accessibilityHidden(true),
          ]}
        >
          {fade("clear", ground, BACKING_FADE.OVER)}
          <Rectangle modifiers={[foregroundStyle(ground)]} />
          {fade(ground, "clear", BACKING_FADE.OUT)}
        </VStack>
      </Background.Content>
    </Background>
  );
}

export function useDockAbove(above: ReactNode | undefined): ReactNode | undefined {
  const latest = useDockLatest();
  const ask = useDockAsk();

  return (
    above ?? (latest === undefined && ask === undefined ? undefined : <DockChips chips={[]} />)
  );
}

export function LatestFoot() {
  return <DockedRow>{useDockAbove(undefined)}</DockedRow>;
}
