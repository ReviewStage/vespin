import { HStack, ViewThatFits, VStack } from "@expo/ui/swift-ui";
import { fixedSize, frame } from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import {
  CHIP_LOOK,
  CHIP_SIZE,
  Chip,
  type ChipLook,
  type ChipSize,
  ChoiceButton,
} from "./button.js";
import { SPACE } from "./tokens/space.js";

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
    <ViewThatFits
      axes="horizontal"
      modifiers={[frame({ minWidth: 0, maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
    >
      <HStack spacing={SPACE.S2} modifiers={[fixedSize()]}>
        {chips}
      </HStack>
      {moreChip === null ? null : (
        <VStack alignment="leading" spacing={SPACE.S2}>
          <HStack spacing={SPACE.S2} modifiers={[fixedSize()]}>
            {optionChips}
          </HStack>
          {moreChip}
        </VStack>
      )}
      {fallback ?? (
        <VStack alignment="leading" spacing={SPACE.S2}>
          {chips}
        </VStack>
      )}
    </ViewThatFits>
  );
}
