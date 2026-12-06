import { HStack, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  fixedSize,
  frame,
  hidden,
  onGeometryChange,
} from "@expo/ui/swift-ui/modifiers";
import { type ReactNode, useState } from "react";
import { CHIP_LOOK, Chip } from "./button.js";
import { SPACE } from "./tokens/space.js";

const ROUNDING = 1;

export type ChipOption = {
  readonly label: string;
  readonly recommended: boolean;
  readonly onPress: () => void;
};

export type ChipAct = {
  readonly label: string;
  readonly onPress: () => void;
};

export function OptionChips({
  options,
  more,
  fallback,
}: {
  readonly options: readonly ChipOption[];
  readonly more?: ChipAct | undefined;
  readonly fallback?: ReactNode | undefined;
}) {
  const [line, setLine] = useState<number | undefined>(undefined);
  const [room, setRoom] = useState<number | undefined>(undefined);
  const stacked = line !== undefined && room !== undefined && line > room + ROUNDING;

  const chips = [
    ...options.map((option) => (
      <Chip
        key={option.label}
        label={option.label}
        look={option.recommended ? CHIP_LOOK.RECOMMENDED : CHIP_LOOK.OPTION}
        onPress={option.onPress}
      />
    )),
    ...(more === undefined
      ? []
      : [
          <Chip
            key={more.label}
            label={more.label}
            look={CHIP_LOOK.QUIET}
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
