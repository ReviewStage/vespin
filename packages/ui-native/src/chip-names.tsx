import type { ChipReach } from "@repo/features/chip-reach";
import type { Entity, KnownNames } from "@repo/features/entity-kind";
import { createContext, type ReactNode, useContext } from "react";
import type { ChipMark } from "./chip-mark-model.js";
import type { Glyph } from "./glyph.js";
import type { RowPreview } from "./row-preview-model.js";

interface ChipCard {
  readonly preview: (name: string) => RowPreview;
  readonly open?:
    | {
        readonly label: string;
        readonly symbol: Glyph;
        readonly onPress: (openLink: (href: string) => void) => void;
      }
    | undefined;
}

export interface ChipNamed {
  readonly names: KnownNames | undefined;
  readonly foundTaskId: string | undefined;
  readonly mark?: ChipMark | undefined;
  readonly reach?: ChipReach | undefined;
  readonly owner?: ChipMark | undefined;
  readonly heardAfter?: string | undefined;
  readonly card?: ChipCard | undefined;
}

export type UseChipNames = (entity: Entity | undefined, workspace: string | undefined) => ChipNamed;

const NOTHING_NAMED: ChipNamed = { names: undefined, foundTaskId: undefined };

const noNames: UseChipNames = () => NOTHING_NAMED;

const ChipNamesContext = createContext<UseChipNames>(noNames);

export function ChipNamesProvider({
  useNames,
  children,
}: {
  readonly useNames: UseChipNames;
  readonly children: ReactNode;
}) {
  return <ChipNamesContext value={useNames}>{children}</ChipNamesContext>;
}

export function useChipNames(entity: Entity | undefined, workspace: string | undefined): ChipNamed {
  const useNames = useContext(ChipNamesContext);

  return useNames(entity, workspace);
}
