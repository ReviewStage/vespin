import {
  githubPageAsked,
  type LinkStanding,
  linkStandingOf,
} from "@repo/features/link-standing-model";
import { LIVE_READ } from "@repo/features/live-wire";
import { keptMarkdownTree, markdownTree } from "@repo/features/markdown-tree";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import {
  keptItems,
  markdownGithubPages,
  type TranscriptItem,
  transcriptGithubWords,
  useKept,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollows } from "../host/live-follow.js";

const NO_PAGES: readonly string[] = [];

export function useLinkStandings(
  words: readonly string[],
  repository: string | null,
  workspace: Workspace | undefined,
  whole = false,
): (page: string) => LinkStanding | undefined {
  const acts = useHostActs();
  const workspaceId = workspace?.github?.active === true ? workspace.id : undefined;

  const pages = useMemo(() => {
    if (workspaceId === undefined) return NO_PAGES;
    const reading = { repository, now: 0, zone: "UTC" };

    const parse = whole ? keptMarkdownTree : markdownTree;

    return [...new Set(words.flatMap((each) => markdownGithubPages(each, reading, parse)))];
  }, [words, repository, workspaceId, whole]);

  useLiveFollows(
    pages,
    (address) =>
      acts[ACT_KIND.TASKS_LINK_STANDING_FOLLOW]({ workspaceId: workspaceId ?? "", address }),
    workspaceId,
  );

  const { data: held } = useQuery({
    ...appStateQuery,
    select: (state) =>
      workspaceId === undefined ? undefined : state[LIVE_READ.LINK_STANDINGS][workspaceId],
  });

  return useCallback(
    (page: string) => {
      const asked = githubPageAsked(page);
      const rows = held?.[page]?.rows;

      return asked === undefined || rows === undefined ? undefined : linkStandingOf(asked, rows);
    },
    [held],
  );
}

/** What GitHub holds of the pages a transcript's chips name, followed for its rows' words that name one, read in its agent's workspace, so a pull request's chip there says it and lifts it as a thread's does. */
export function useTranscriptLinkStandings(
  items: readonly TranscriptItem[],
  repository: string | null,
  workspaceId: string | undefined,
): (page: string) => LinkStanding | undefined {
  const { data: workspaces } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const built = useMemo(() => transcriptGithubWords(items), [items]);
  // Note that the words are kept while the same, so a row streaming in that names no GitHub page reads none of them again.
  const words = useKept(built, keptItems);

  return useLinkStandings(
    words,
    repository,
    workspaces?.find((each) => each.id === workspaceId),
  );
}
