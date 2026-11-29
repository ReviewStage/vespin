// dock-latest.tsx -- Jump to latest, handed by the transcript a dock holds to the row of capsules over the dock's composer, where it stands, with how many rows landed below the reader.

import { landedBelow } from "@repo/features/new-below-model";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

/** How far a log stands from its newest row before Jump to latest is offered, in points. */
export const LATEST_REACH = 240;

/** What the dock's content offers while the reader stands scrolled back: the press that brings it to its newest row, and how many rows landed below the reader since they scrolled back (`@repo/features/new-below-model`). */
interface Latest {
  readonly onPress: () => void;
  readonly count: number;
}

/** Offers the dock's jump, or takes it back with none; none outside a dock. */
const OfferLatest = createContext<((jump: Latest | undefined) => void) | undefined>(undefined);

/** The jump the dock's content offers now, while the reader stands scrolled back from its newest row; none otherwise. */
const DockLatest = createContext<Latest | undefined>(undefined);

/** Says the dock's composer sent the reader's words; none outside a dock. */
const SaySent = createContext<(() => void) | undefined>(undefined);

/** How many times the dock's composer has sent, which its content hears change. */
const DockSent = createContext(0);

/**
 * Holds the one Jump to latest of a dock: its content, such as an agent's
 * transcript, offers it once the reader scrolls back and takes it back at
 * the newest row, and the row of capsules over the dock's composer draws it
 * at its end (`DockChips`), so the press stands in the composer's row rather
 * than floating over the transcript. It also hears the dock's composer
 * send (`useSaySent`), which its content, such as a thread, hears to bring
 * the reader to its newest row, where the reply lands, as Slack does.
 */
export function DockLatestProvider({ children }: { readonly children: ReactNode }) {
  const [latest, setLatest] = useState<Latest | undefined>(undefined);
  const [sent, setSent] = useState(0);
  const offer = useCallback((next: Latest | undefined) => setLatest(next), []);
  const saySent = useCallback(() => setSent((was) => was + 1), []);

  return (
    <OfferLatest value={offer}>
      <SaySent value={saySent}>
        <DockSent value={sent}>
          <DockLatest value={latest}>{children}</DockLatest>
        </DockSent>
      </SaySent>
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

/**
 * How many of a log's rows, by their `keys` first to last, landed below the
 * reader while `away` from its newest row: those after the last row the log
 * held as they went away that it did not hold then, rows opened up or read
 * in among those held counting none (`@repo/features/new-below-model`),
 * none while they stand at the newest row, which the dock's Jump to latest
 * says.
 */
export function useLandedBelow(keys: readonly string[], away: boolean): number {
  const [seen, setSeen] = useState<readonly string[] | undefined>(undefined);
  const latest = useRef(keys);

  useEffect(() => {
    latest.current = keys;
  }, [keys]);

  useEffect(() => {
    setSeen(away ? latest.current : undefined);
  }, [away]);

  return useMemo(() => (seen === undefined ? 0 : landedBelow(seen, keys)), [seen, keys]);
}

/** Says the dock's composer sent the reader's words, which its content hears (`useDockSent`); none outside a dock. */
export function useSaySent(): (() => void) | undefined {
  return useContext(SaySent);
}

/** How many times the dock's composer has sent, which a log hears change to bring the reader to its newest row; none outside a dock. */
export function useDockSent(): number {
  return useContext(DockSent);
}
