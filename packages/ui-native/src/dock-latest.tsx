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

export const LATEST_REACH = 240;

interface Latest {
  readonly onPress: () => void;
  readonly count: number;
}

const OfferLatest = createContext<((jump: Latest | undefined) => void) | undefined>(undefined);

const DockLatest = createContext<Latest | undefined>(undefined);

const SaySent = createContext<(() => void) | undefined>(undefined);

const DockSent = createContext(0);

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

export function useOfferLatest(): ((jump: Latest | undefined) => void) | undefined {
  return useContext(OfferLatest);
}

export function useDockLatest(): Latest | undefined {
  return useContext(DockLatest);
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
