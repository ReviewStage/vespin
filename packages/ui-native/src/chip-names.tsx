// chip-names.tsx -- what a chip in a line of words is called by the entity it names, and the task its number names, as the app holds them, read as the chip draws, as the panel's chip reads the window's names (`useNamesOf`).

import type { Entity, KnownNames } from "@repo/features/entity-kind";
import { createContext, type ReactNode, useContext } from "react";
import type { ChipMark } from "./chip-mark-model.js";

/** What the app holds of the one entity a chip names. */
export interface ChipNamed {
  /** Its names; none where the app holds none, as for a task still being found, one the reader may not open, or one deleted. */
  readonly names: KnownNames | undefined;
  /** The id of the task its link names by its number, as the app found it, which its mark is read by; none for any other link, or while it is found. */
  readonly foundTaskId: string | undefined;
  /** Its mark as a read of its link's own workspace holds it, an automation's or a machine's, which wins over the one the app's root holds (`ChipMarkProvider`); none where that read holds none. */
  readonly mark?: ChipMark | undefined;
}

/**
 * What the app holds of the one entity a chip names, under the workspace
 * its link was written in, which a task's number counts within. Note that it
 * is a hook: a chip calls it as it draws, so it reads what it names by key
 * and draws again as that moves.
 */
export type UseChipNames = (entity: Entity | undefined, workspace: string | undefined) => ChipNamed;

const NOTHING_NAMED: ChipNamed = { names: undefined, foundTaskId: undefined };

const noNames: UseChipNames = () => NOTHING_NAMED;

const ChipNamesContext = createContext<UseChipNames>(noNames);

/**
 * Hands every line of words under it the app's reading of what its chips
 * name, so a bare link to a task, an agent, or a person says its name now,
 * as the panel's chip does, rather than its kind. It stands at the app's
 * root and is never swapped, since a chip calls what it hands as a hook.
 */
export function ChipNamesProvider({
  useNames,
  children,
}: {
  readonly useNames: UseChipNames;
  readonly children: ReactNode;
}) {
  return <ChipNamesContext value={useNames}>{children}</ChipNamesContext>;
}

/** What the app holds of the entity a chip names; nothing outside a `ChipNamesProvider`. */
export function useChipNames(entity: Entity | undefined, workspace: string | undefined): ChipNamed {
  const useNames = useContext(ChipNamesContext);

  return useNames(entity, workspace);
}
