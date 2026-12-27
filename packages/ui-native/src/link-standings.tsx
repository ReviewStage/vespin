import type { LinkStanding } from "@repo/features/link-standing-model";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export type LinkStandingOf = (page: string) => LinkStanding | undefined;

export type UseLinkStandings = (pages: readonly string[]) => LinkStandingOf;

const NO_PAGES: readonly string[] = [];

const LinkStandingsContext = createContext<UseLinkStandings | undefined>(undefined);

export function LinkStandingsProvider({
  useStandings,
  children,
}: {
  readonly useStandings: UseLinkStandings;
  readonly children: ReactNode;
}) {
  return <LinkStandingsContext value={useStandings}>{children}</LinkStandingsContext>;
}

export function loadedStandings(useStandings: UseLinkStandings | undefined): UseLinkStandings {
  if (useStandings === undefined) {
    throw new Error("A GitHub chip was drawn outside a LinkStandingsProvider.");
  }

  return useStandings;
}

export function useLinkStandings(pages: readonly string[]): LinkStandingOf {
  const useStandings = loadedStandings(useContext(LinkStandingsContext));

  return useStandings(pages);
}

export function useLinkStanding(page: string | undefined): LinkStanding | undefined {
  const pages = useMemo(() => (page === undefined ? NO_PAGES : [page]), [page]);
  const standingOf = useLinkStandings(pages);

  return page === undefined ? undefined : standingOf(page);
}

export type ReadLinkStanding = (page: string) => Promise<LinkStanding | undefined>;

export function standingsAsked(
  onRead: (page: string, standing: LinkStanding) => void,
): (page: string, read: ReadLinkStanding) => Promise<void> {
  const asked = new Set<string>();

  return async (page, read) => {
    if (asked.has(page)) return;
    asked.add(page);
    const standing = await read(page).catch(() => undefined);

    if (standing === undefined) asked.delete(page);
    else onRead(page, standing);
  };
}

const NONE_READ: ReadonlyMap<string, LinkStanding> = new Map();

const ReadStandingsContext = createContext({
  held: NONE_READ,
  ask: (_page: string): void => undefined,
});

function useReadStandings(pages: readonly string[]): LinkStandingOf {
  const { held, ask } = useContext(ReadStandingsContext);

  useEffect(() => {
    for (const page of pages) ask(page);
  }, [pages, ask]);

  return useCallback((page: string) => held.get(page), [held]);
}

export function ReadLinkStandingsProvider({
  read,
  children,
}: {
  readonly read: ReadLinkStanding | undefined;
  readonly children: ReactNode;
}) {
  const [held, setHeld] = useState(NONE_READ);

  const [askOnce] = useState(() =>
    standingsAsked((page, standing) => setHeld((was) => new Map(was).set(page, standing))),
  );

  const ask = useCallback(
    (page: string) => {
      if (read !== undefined) void askOnce(page, read);
    },
    [read, askOnce],
  );

  const value = useMemo(() => ({ held, ask }), [held, ask]);

  return (
    <ReadStandingsContext value={value}>
      <LinkStandingsProvider useStandings={useReadStandings}>{children}</LinkStandingsProvider>
    </ReadStandingsContext>
  );
}
