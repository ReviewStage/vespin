import {
  githubPageAsked,
  type LinkStanding,
  linkStandingOf,
} from "@repo/features/link-standing-model";
import { LIVE_READ } from "@repo/features/live-wire";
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

function selectNothing(): undefined {
  return undefined;
}

export function useLinkStandings(
  words: readonly string[],
  repository: string | null,
  workspace: Workspace | undefined,
): (page: string) => LinkStanding | undefined {
  const acts = useHostActs();
  const workspaceId = workspace?.github?.active === true ? workspace.id : undefined;

  const pages = useMemo(() => {
    if (workspaceId === undefined) return NO_PAGES;
    const reading = { repository, now: 0, zone: "UTC" };

    return [...new Set(words.flatMap((each) => markdownGithubPages(each, reading)))];
  }, [words, repository, workspaceId]);

  useLiveFollows(
    pages,
    (address) =>
      acts[ACT_KIND.TASKS_LINK_STANDING_FOLLOW]({ workspaceId: workspaceId ?? "", address }),
    workspaceId,
  );

  const { data: held } = useQuery({
    ...appStateQuery,
    enabled: workspaceId !== undefined,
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

export function useWordsLinkStandings(
  built: readonly string[],
  repository: string | null,
  workspaceId: string | undefined,
): (page: string) => LinkStanding | undefined {
  const { data: workspaces } = useQuery({
    ...appStateQuery,
    enabled: workspaceId !== undefined,
    select: workspaceId === undefined ? selectNothing : selectWorkspaces,
  });

  const words = useKept(built, keptItems);

  return useLinkStandings(
    words,
    repository,
    workspaces?.find((each) => each.id === workspaceId),
  );
}

export function useTranscriptLinkStandings(
  items: readonly TranscriptItem[],
  repository: string | null,
  workspaceId: string | undefined,
): (page: string) => LinkStanding | undefined {
  const words = useMemo(() => transcriptGithubWords(items), [items]);

  return useWordsLinkStandings(words, repository, workspaceId);
}
