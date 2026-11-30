// dock-latest.tsx -- Jump to latest, handed by the transcript a dock holds to the row of capsules over the dock's composer, where it stands, with how many rows landed below the reader.

import { createContext, type ReactNode, useCallback, useContext, useState } from "react";

/** What the dock's content offers while the reader stands scrolled back: the press that brings it to its newest row, and how many rows landed below the reader since they scrolled back (`@repo/features/new-below-model`). */
interface Latest {
  readonly onPress: () => void;
  readonly count: number;
}

/** Offers the dock's jump, or takes it back with none; none outside a dock. */
const OfferLatest = createContext<((jump: Latest | undefined) => void) | undefined>(undefined);

/** The jump the dock's content offers now, while the reader stands scrolled back from its newest row; none otherwise. */
const DockLatest = createContext<Latest | undefined>(undefined);

/**
 * Holds the one Jump to latest of a dock: its content, such as an agent's
 * transcript, offers it once the reader scrolls back and takes it back at
 * the newest row, and the row of capsules over the dock's composer draws it
 * at its end (`DockChips`), so the press stands in the composer's row rather
 * than floating over the transcript.
 */
export function DockLatestProvider({ children }: { readonly children: ReactNode }) {
  const [latest, setLatest] = useState<Latest | undefined>(undefined);
  const offer = useCallback((next: Latest | undefined) => setLatest(next), []);

  return (
    <OfferLatest value={offer}>
      <DockLatest value={latest}>{children}</DockLatest>
    </OfferLatest>
  );
}

/** Offers the dock's Jump to latest, or takes it back with none; none outside a dock. */
export function useOfferLatest(): ((jump: Latest | undefined) => void) | undefined {
  return useContext(OfferLatest);
}

/** The dock's Jump to latest while its content offers it; none otherwise, and outside a dock. */
export function useDockLatest(): Latest | undefined {
  return useContext(DockLatest);
}
