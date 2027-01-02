import { landedBelow } from "@repo/brand/new-below";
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
import type { Latest } from "./dock-latest-model.js";
import type { Glyph } from "./glyph.js";

export const LATEST_REACH = 240;

export const ASK_SEEN_REACH = 120;

export interface DockAsk {
  readonly glyph: Glyph;
  readonly words: string;
  readonly onPress: () => void;
}

const OfferAsk = createContext<((ask: DockAsk | undefined) => void) | undefined>(undefined);

const DockAskShown = createContext<DockAsk | undefined>(undefined);

const OfferLatest = createContext<((jump: Latest | undefined) => void) | undefined>(undefined);

const DockLatest = createContext<Latest | undefined>(undefined);

const TellRowStands = createContext<((stands: boolean) => void) | undefined>(undefined);

const RowStands = createContext(false);

const SaySent = createContext<(() => void) | undefined>(undefined);

const DockSent = createContext(0);

export function DockLatestProvider({ children }: { readonly children: ReactNode }) {
  const [latest, setLatest] = useState<Latest | undefined>(undefined);
  const [rowStands, setRowStands] = useState(false);
  const [sent, setSent] = useState(0);
  const [ask, setAsk] = useState<DockAsk | undefined>(undefined);
  const offer = useCallback((next: Latest | undefined) => setLatest(next), []);
  const offerAsk = useCallback((next: DockAsk | undefined) => setAsk(next), []);
  const saySent = useCallback(() => setSent((was) => was + 1), []);

  return (
    <OfferLatest value={offer}>
      <SaySent value={saySent}>
        <DockSent value={sent}>
          <DockLatest value={latest}>
            <OfferAsk value={offerAsk}>
              <DockAskShown value={ask}>
                <TellRowStands value={setRowStands}>
                  <RowStands value={rowStands}>{children}</RowStands>
                </TellRowStands>
              </DockAskShown>
            </OfferAsk>
          </DockLatest>
        </DockSent>
      </SaySent>
    </OfferLatest>
  );
}

export function useOfferLatest(): ((jump: Latest | undefined) => void) | undefined {
  return useContext(OfferLatest);
}

export function useDockLatest(): Latest | undefined {
  return useContext(DockLatest);
}

export function useTellRowStands(): ((stands: boolean) => void) | undefined {
  return useContext(TellRowStands);
}

export function useRowStands(): boolean {
  return useContext(RowStands);
}

export function useOfferAsk(): ((ask: DockAsk | undefined) => void) | undefined {
  return useContext(OfferAsk);
}

export function useDockAsk(): DockAsk | undefined {
  return useContext(DockAskShown);
}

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

export function useSaySent(): (() => void) | undefined {
  return useContext(SaySent);
}

export function useDockSent(): number {
  return useContext(DockSent);
}
