import type { ShareSnapshotRead } from "@repo/features/ios-share-wire";
import type { LinkStanding } from "@repo/features/link-standing-model";
import { type LinkStandingOf, LinkStandingsProvider } from "@repo/ui-native/share-sheet";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

const NONE_HELD: ReadonlyMap<string, LinkStanding> = new Map();

const ShareStandingsContext = createContext({
  held: NONE_HELD,
  ask: (_page: string): void => undefined,
});

function useShareStandings(pages: readonly string[]): LinkStandingOf {
  const { held, ask } = useContext(ShareStandingsContext);

  useEffect(() => {
    for (const page of pages) ask(page);
  }, [pages, ask]);

  return useCallback((page: string) => held.get(page), [held]);
}

export function ShareLinkStandings({
  snapshot,
  read,
  children,
}: {
  readonly snapshot: ShareSnapshotRead | undefined;
  readonly read: (snapshot: ShareSnapshotRead, page: string) => Promise<LinkStanding | undefined>;
  readonly children: ReactNode;
}) {
  const [held, setHeld] = useState(NONE_HELD);
  const [asked] = useState(() => new Set<string>());

  const ask = useCallback(
    (page: string) => {
      if (snapshot === undefined || asked.has(page)) return;
      asked.add(page);

      void read(snapshot, page)
        .catch(() => undefined)
        .then((standing) => {
          if (standing !== undefined) setHeld((was) => new Map(was).set(page, standing));
        });
    },
    [snapshot, read, asked],
  );

  const value = useMemo(() => ({ held, ask }), [held, ask]);

  return (
    <ShareStandingsContext value={value}>
      <LinkStandingsProvider useStandings={useShareStandings}>{children}</LinkStandingsProvider>
    </ShareStandingsContext>
  );
}
