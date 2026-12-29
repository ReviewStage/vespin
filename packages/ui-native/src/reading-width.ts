import type { ModifierConfig } from "@expo/ui/swift-ui/modifiers";
import { onGeometryChange } from "@expo/ui/swift-ui/modifiers";
import { createContext, useContext, useMemo, useState } from "react";
import { sideMargins } from "./interactions.js";
import { READING_WIDTH } from "./tokens/space.js";

export function readingSides(width: number): number {
  return Math.max(0, (width - READING_WIDTH) / 2);
}

export const ReadingSidesContext = createContext(0);

export function useReadingSides(): number {
  return useContext(ReadingSidesContext);
}

export type ReadingColumn = {
  readonly sides: number;
  readonly modifiers: readonly ModifierConfig[];
};

export function useReadingColumn(): ReadingColumn {
  const [width, setWidth] = useState(0);
  const sides = readingSides(width);

  return useMemo(
    () => ({
      sides,
      modifiers: [
        onGeometryChange(({ width: next }) => setWidth(next)),
        ...(sides > 0 ? [sideMargins(sides)] : []),
      ],
    }),
    [sides],
  );
}
