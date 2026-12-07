import { HStack, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  fixedSize,
  frame,
  hidden,
  onGeometryChange,
} from "@expo/ui/swift-ui/modifiers";
import { type ReactNode, useState } from "react";
import {
  CHIP_LOOK,
  CHIP_SIZE,
  Chip,
  type ChipLook,
  type ChipSize,
  ChoiceButton,
} from "./button.js";
import { SPACE } from "./tokens/space.js";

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
  const [room, setRoom] = useState<number | undefined>(undefined);
  const stacked = line !== undefined && room !== undefined && line > room + ROUNDING;

  const chips = [
    ...options.map((option) =>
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
    ),
    ...(more === undefined
      ? []
      : [
          <Chip
            key={more.label}
            label={more.label}
            look={more.look ?? CHIP_LOOK.QUIET}
            size={size}
            onPress={more.onPress}
          />,
        ]),
  ];

  return (
    <ZStack
      alignment="topLeading"
      modifiers={[
        frame({ minWidth: 0, maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        onGeometryChange(({ width }) => setRoom(width)),
      ]}
    >
      {stacked ? (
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
      </HStack>
    </ZStack>
  );
}
