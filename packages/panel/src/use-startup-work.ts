import type { AppState, AppStateSnapshot } from "@repo/host/app-state";
import { sessionReplayBootstrap, sharesUsageData } from "@repo/host/app-state";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { useEffect, useRef } from "react";
import { appPlatform } from "./app-platform.js";
import { usePrefetchEditorBundle } from "./bundle-loader.js";
import {
  prefetchAgentPlaces,
  prefetchDescriptionComments,
  prefetchManagerSettings,
  prefetchPanes,
  releasePullRequestTabPrefetch,
} from "./desktop/pages-on-demand.js";
import { usePrefetchMarkdownHtmlParser } from "./markdown-html-parser.js";
import type { SessionReplayWord } from "./session-replay.js";
import { IDLE_TIMEOUT_MS, useWhenIdle } from "./use-when-idle.js";

let lastApplied: SessionReplayWord | undefined;

function applyReplay(word: SessionReplayWord): void {
  lastApplied = word;
  appPlatform().applySessionReplay(word);
}

export function applyStandingReplay(state: AppStateSnapshot | undefined): void {
  const usageData = state && sharesUsageData(state);

  if (state === undefined || usageData === undefined) return;
  const word = sessionReplayBootstrap(state, usageData);

  const workspaceId =
    lastApplied?.accountId === word.accountId ? lastApplied?.workspaceId : undefined;

  applyReplay({ ...word, ...(workspaceId ? { workspaceId } : undefined) });
}

export function useSessionReplay(
  run: AppState["run"] | undefined,
  sessionReplay: AppState["sessionReplay"] | undefined,
  usageData: boolean | undefined,
  workspaceId: string | undefined,
): void {
  const applied = useRef<SessionReplayWord | undefined>(undefined);
  useEffect(() => {
    if (!run || !sessionReplay || usageData === undefined) return;

    const word = {
      ...sessionReplayBootstrap({ run, sessionReplay }, usageData),
      ...(workspaceId ? { workspaceId } : undefined),
    };

    if (sameWord(applied.current, word)) return;
    applied.current = word;
    applyReplay(word);
  }, [run, sessionReplay, usageData, workspaceId]);
}

function sameWord(before: SessionReplayWord | undefined, after: SessionReplayWord): boolean {
  return (
    before !== undefined &&
    before.permitted === after.permitted &&
    before.flags === after.flags &&
    before.appVersion === after.appVersion &&
    before.packaged === after.packaged &&
    before.accountId === after.accountId &&
    before.name === after.name &&
    before.email === after.email &&
    before.workspaceId === after.workspaceId
  );
}

export function usePrefetchBundles(): void {
  const prefetchEditorBundle = usePrefetchEditorBundle();
  const prefetchMarkdownHtmlParser = usePrefetchMarkdownHtmlParser();
  useWhenIdle(() => {
    void prefetchDescriptionComments().catch(() => undefined);
    void Promise.all([loadMarkdown().catch(() => undefined), prefetchAgentPlaces()])
      .then(prefetchManagerSettings)
      .catch(() => undefined)
      .then(() => {
        releasePullRequestTabPrefetch();
        prefetchEditorBundle();
        prefetchMarkdownHtmlParser();
        void prefetchPanes().catch(() => undefined);
      });
  }, IDLE_TIMEOUT_MS.PREFETCH);
}
