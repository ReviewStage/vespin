import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
} from "react";

interface FloorEntry {
  readonly place: string;
  readonly clearance: number;
}

export interface NoticeFloor {
  readonly standDock: (place: string, clearance: number) => () => void;
  readonly standTabs: (place: string, clearance: number) => () => void;
}

export const NoticeFloorContext = createContext<NoticeFloor | undefined>(undefined);

export const NoticeScreenFocused = createContext(true);

function replaceEntry(
  entries: readonly FloorEntry[],
  place: string,
  clearance: number,
): readonly FloorEntry[] {
  return [...entries.filter((entry) => entry.place !== place), { place, clearance }];
}

function removeEntry(entries: readonly FloorEntry[], place: string): readonly FloorEntry[] {
  return entries.filter((entry) => entry.place !== place);
}

export function useNoticeFloorState() {
  const [docks, setDocks] = useState<readonly FloorEntry[]>([]);
  const [tabEntries, setTabEntries] = useState<readonly FloorEntry[]>([]);

  const standDock = useCallback((place: string, clearance: number) => {
    setDocks((were) => replaceEntry(were, place, clearance));

    return () => setDocks((were) => removeEntry(were, place));
  }, []);

  const standTabs = useCallback((place: string, clearance: number) => {
    setTabEntries((were) => replaceEntry(were, place, clearance));

    return () => setTabEntries((were) => removeEntry(were, place));
  }, []);

  const floor = useMemo<NoticeFloor>(() => ({ standDock, standTabs }), [standDock, standTabs]);

  return {
    floor,
    dock: docks.at(-1)?.clearance ?? 0,
    tabs: tabEntries.at(-1)?.clearance ?? 0,
  };
}

export function useNoticeDock(clearance: number): void {
  const floor = useContext(NoticeFloorContext);
  const focused = useContext(NoticeScreenFocused);
  const place = useId();

  useEffect(
    () =>
      floor !== undefined && focused && clearance > 0
        ? floor.standDock(place, clearance)
        : undefined,
    [floor, focused, place, clearance],
  );
}

export function useNoticeTabs(inFront: boolean, clearance: number): void {
  const floor = useContext(NoticeFloorContext);
  const place = useId();

  useEffect(
    () =>
      floor !== undefined && inFront && clearance > 0
        ? floor.standTabs(place, clearance)
        : undefined,
    [floor, inFront, place, clearance],
  );
}

export function NoticeScreenFocus({
  inFront,
  children,
}: {
  readonly inFront: boolean;
  readonly children: ReactNode;
}) {
  return <NoticeScreenFocused value={inFront}>{children}</NoticeScreenFocused>;
}
