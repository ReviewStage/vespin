import { HStack, Spacer, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  fixedSize,
  frame,
  hidden,
  onGeometryChange,
} from "@expo/ui/swift-ui/modifiers";
import { type ReactNode, useEffect, useState } from "react";
import {
  CHIP_LOOK,
  CHIP_SIZE,
  Chip,
  type ChipLook,
  type ChipSize,
  ChoiceButton,
} from "./button.js";
import { SPACE } from "./tokens/space.js";
import { traceLine } from "./trace-line.js";

const ROUNDING = 1;

export type ChipOption = {
  readonly label: string;
  readonly recommended: boolean;
  readonly picked?: boolean | undefined;
  readonly onPress?: (() => void) | undefined;
};

export type ChipAct = {
  readonly label: string;
  readonly look?: ChipLook | undefined;
  readonly onPress: () => void;
};

function optionLook(option: ChipOption): ChipLook {
  if (option.picked === true) return CHIP_LOOK.PICKED;

  return option.recommended ? CHIP_LOOK.RECOMMENDED : CHIP_LOOK.OPTION;
}

export function OptionChips({
  options,
  more,
  fallback,
  size = CHIP_SIZE.REGULAR,
}: {
  readonly options: readonly ChipOption[];
  readonly more?: ChipAct | undefined;
  readonly fallback?: ReactNode | undefined;
  readonly size?: ChipSize | undefined;
}) {
  const [line, setLine] = useState<number | undefined>(undefined);
  const [optionsLine, setOptionsLine] = useState<number | undefined>(undefined);
  const [room, setRoom] = useState<number | undefined>(undefined);

  const fits = (width: number | undefined) =>
    width === undefined || room === undefined || width <= room + ROUNDING;

  const stacked = !fits(line);
  const moreBelow = stacked && more !== undefined && fits(optionsLine);

  useEffect(() => {
    traceLine(
      `optionChips stacked ${stacked} moreBelow ${moreBelow} line ${line ?? "none"} room ${room ?? "none"}`,
    );
  }, [stacked, moreBelow, line === undefined, room === undefined]);

  const optionChips = options.map((option) =>
    size === CHIP_SIZE.BUTTON || option.onPress === undefined ? (
      <ChoiceButton
        key={option.label}
        label={option.label}
        picked={option.picked === true}
        recommended={option.recommended}
        onPress={option.onPress}
      />
    ) : (
      <Chip
        key={option.label}
        label={option.label}
        look={optionLook(option)}
        size={size}
        onPress={option.onPress}
      />
    ),
  );

  const moreChip =
    more === undefined ? null : (
      <Chip
        key={more.label}
        label={more.label}
        look={more.look ?? CHIP_LOOK.QUIET}
        size={size}
        onPress={more.onPress}
      />
    );

  const chips = moreChip === null ? optionChips : [...optionChips, moreChip];

  return (
    <ZStack
      alignment="topLeading"
      modifiers={[frame({ minWidth: 0, maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
    >
      <HStack
        modifiers={[
          frame({ maxWidth: Number.POSITIVE_INFINITY, maxHeight: 0 }),
          onGeometryChange(({ width }) => setRoom(width)),
        ]}
      >
        <Spacer />
      </HStack>
      {moreBelow ? (
        <VStack alignment="leading" spacing={SPACE.S2}>
          <HStack spacing={SPACE.S2} modifiers={[fixedSize()]}>
            {optionChips}
          </HStack>
          {moreChip}
        </VStack>
      ) : stacked ? (
        (fallback ?? (
          <VStack alignment="leading" spacing={SPACE.S2}>
            {chips}
          </VStack>
        ))
      ) : (
        <HStack spacing={SPACE.S2} modifiers={[fixedSize()]}>
          {chips}
        </HStack>
      )}
      <HStack modifiers={[frame({ width: 0, height: 0 }), hidden(), accessibilityHidden(true)]}>
        <HStack
          spacing={SPACE.S2}
          modifiers={[fixedSize(), onGeometryChange(({ width }) => setLine(width))]}
        >
          {chips}
        </HStack>
        <HStack
          spacing={SPACE.S2}
          modifiers={[fixedSize(), onGeometryChange(({ width }) => setOptionsLine(width))]}
        >
          {optionChips}
        </HStack>
      </HStack>
    </ZStack>
  );
}
