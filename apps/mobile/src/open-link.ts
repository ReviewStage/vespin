import type { ProductOpenedFrom } from "@repo/features/analytics";
import {
  iosAppRouteOfAddress,
  iosHostConnectCode,
  iosRepositoryPullRequestRoute,
} from "@repo/features/ios-app-links";
import { pullRequestAddressOf } from "@repo/features/link-grammar";
import { selectPullRequestsOnGitHub } from "@repo/host/app-state-reads";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { openURL } from "expo-linking";
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { handHostConnect } from "./host-connect-link.js";
import { useOnTabHeld } from "./inbox/use-held-route.js";
import { notePick } from "./row-picks.js";
import { useOnOwnTab } from "./tab-route.js";

export const LINK_OPENS = {
  OVER: "over",
  OUT_OF_SHEET: "out-of-sheet",
} as const;

export type LinkOpens = (typeof LINK_OPENS)[keyof typeof LINK_OPENS];

export const ON_TAB_ANCHORED = { withAnchor: true } as const;

export function openInSafari(address: string): void {
  openURL(address).catch((cause: unknown) => console.error("The address did not open.", cause));
}

function pullRequestsOnGitHubNow(client: QueryClient): boolean {
  const state = client.getQueryData(appStateQuery.queryKey);

  return state !== undefined && selectPullRequestsOnGitHub(state);
}

export interface OpenedPullRequest {
  readonly url: string;
  readonly workspaceId: string | undefined;
  readonly agentId: string;
  readonly from?: ProductOpenedFrom | undefined;
}

export function useOpenPullRequest(): (pullRequest: OpenedPullRequest) => void {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const client = useQueryClient();

  return useCallback(
    ({ url, workspaceId, agentId, from }) => {
      const named = pullRequestAddressOf(url);

      if (workspaceId === undefined || named === undefined || pullRequestsOnGitHubNow(client)) {
        openInSafari(url);

        return;
      }

      if (from !== undefined) notePick(from);
      router.push(onOwnTab(iosRepositoryPullRequestRoute({ workspaceId, ...named }, agentId)));
    },
    [router, onOwnTab, client],
  );
}

export function useOpenLink(
  workspaceId?: string | undefined,
  opens: LinkOpens = LINK_OPENS.OVER,
): (address: string) => void {
  const router = useRouter();
  const onTab = useOnTabHeld();
  const client = useQueryClient();

  return useCallback(
    (address: string) => {
      const code = iosHostConnectCode(address);

      if (code !== undefined) {
        handHostConnect(code);

        return;
      }

      const route = iosAppRouteOfAddress(
        address,
        pullRequestsOnGitHubNow(client) ? undefined : workspaceId,
      );

      if (route === undefined) openInSafari(address);
      else if (opens === LINK_OPENS.OUT_OF_SHEET) router.dismissTo(onTab(route), ON_TAB_ANCHORED);
      else router.push(onTab(route), ON_TAB_ANCHORED);
    },
    [router, onTab, client, workspaceId, opens],
  );
}
