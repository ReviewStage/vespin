// dock-latest.tsx -- Jump to latest, handed by the transcript a dock holds to the row of capsules over the dock's composer, where it stands.

import { createContext, type ReactNode, useCallback, useContext, useState } from "react";

/** Brings the dock's content to its newest row, as Jump to latest's press does. */
type Jump = () => void;

/** Offers the dock's jump, or takes it back with none; none outside a dock. */
const OfferLatest = createContext<((jump: Jump | undefined) => void) | undefined>(undefined);

/** The jump the dock's content offers now, while the reader stands scrolled back from its newest row; none otherwise. */
const DockLatest = createContext<Jump | undefined>(undefined);

/**
 * Holds the one Jump to latest of a dock: its content, such as an agent's
 * transcript, offers it once the reader scrolls back and takes it back at
 * the newest row, and the row of capsules over the dock's composer draws it
 * at its end (`DockChips`), so the press stands in the composer's row rather
 * than floating over the transcript.
 */
export function DockLatestProvider({ children }: { readonly children: ReactNode }) {
  const [jump, setJump] = useState<Jump | undefined>(undefined);
  // Note that the jump is set through an updater, since a function handed to the setter is called as one.
  const offer = useCallback((next: Jump | undefined) => setJump(() => next), []);

  return (
    <OfferLatest value={offer}>
      <DockLatest value={jump}>{children}</DockLatest>
    </OfferLatest>
  );
}

/** Offers the dock's Jump to latest, or takes it back with none; none outside a dock. */
export function useOfferLatest(): ((jump: Jump | undefined) => void) | undefined {
  return useContext(OfferLatest);
}

/** The dock's Jump to latest while its content offers it; none otherwise, and outside a dock. */
export function useDockLatest(): Jump | undefined {
  return useContext(DockLatest);
}
