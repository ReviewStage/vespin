import type { Entity } from "@repo/features/entity-kind";
import { Equal } from "effect";
import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from "react";
import type { ChipMark, ChipMarkOf } from "./chip-mark-model.js";
import { type HeldValue, heldValue, useHeldValue } from "./held-value.js";

const NO_MARKS: ChipMarkOf = () => undefined;

export const ChipMarksContext = createContext<HeldValue<ChipMarkOf>>(heldValue(NO_MARKS));

export function ChipMarkProvider({
  markOf,
  children,
}: {
  readonly markOf: ChipMarkOf;
  readonly children: ReactNode;
}) {
  const [held] = useState(() => heldValue(markOf));

  useLayoutEffect(() => {
    if (held.read() !== markOf) held.set(markOf);
  }, [held, markOf]);

  return <ChipMarksContext value={held}>{children}</ChipMarksContext>;
}

export function useChipMarkOf(): ChipMarkOf {
  return useHeldValue(useContext(ChipMarksContext));
}

function markKeeper(): (built: ChipMark | undefined) => ChipMark | undefined {
  let kept: ChipMark | undefined;

  return (built) => {
    if (!Equal.equals(kept, built)) kept = built;

    return kept;
  };
}

function markReader(
  entity: Entity | undefined,
  keep: ReturnType<typeof markKeeper>,
): (markOf: ChipMarkOf) => ChipMark | undefined {
  let read: { readonly markOf: ChipMarkOf; readonly mark: ChipMark | undefined } | undefined;

  return (markOf) => {
    if (read?.markOf !== markOf)
      read = { markOf, mark: keep(entity === undefined ? undefined : markOf(entity)) };

    return read.mark;
  };
}

export function useChipMark(entity: Entity | undefined): ChipMark | undefined {
  const [keep] = useState(markKeeper);

  return useHeldValue(useContext(ChipMarksContext), markReader(entity, keep));
}
