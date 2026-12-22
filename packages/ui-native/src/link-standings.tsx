import type { LinkStanding } from "@repo/features/link-standing-model";
import { createContext, type ReactNode, useContext, useMemo } from "react";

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
