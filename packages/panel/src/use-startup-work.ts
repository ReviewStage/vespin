import type { AppState } from "@repo/host/app-state";
import { sessionReplayBootstrap } from "@repo/host/app-state";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { useCallback, useEffect, useRef } from "react";
import { appPlatform } from "./app-platform.js";
import { usePrefetchEditorBundle } from "./bundle-loader.js";
import {
  prefetchAgentPlaces,
  prefetchDescriptionComments,
  prefetchManagerSettings,
  releasePullRequestTabPrefetch,
} from "./desktop/pages-on-demand.js";
import { useFlagClientWanted } from "./feature-flags.js";
import { usePrefetchMarkdownHtmlParser } from "./markdown-html-parser.js";
import type { SessionReplayWord } from "./session-replay.js";
import { IDLE_TIMEOUT_MS, useWhenIdle } from "./use-when-idle.js";

export function useSessionReplay(
  run: AppState["run"] | undefined,
  sessionReplay: AppState["sessionReplay"] | undefined,
  usageData: boolean | undefined,
  workspaceId: string | undefined,
): void {
  const applied = useRef<SessionReplayWord | undefined>(undefined);
  const started = useRef(false);
  const latest = useRef<SessionReplayWord | undefined>(undefined);

  const tell = useCallback((word: SessionReplayWord | undefined) => {
    if (!word || sameWord(applied.current, word)) return;
    applied.current = word;
    appPlatform().applySessionReplay(word);
  }, []);

  useEffect(() => {
    latest.current =
      run && sessionReplay && usageData !== undefined
        ? {
            ...sessionReplayBootstrap({ run, sessionReplay }, usageData),
            ...(workspaceId ? { workspaceId } : undefined),
          }
        : undefined;

    if (started.current) tell(latest.current);
  }, [run, sessionReplay, usageData, workspaceId, tell]);

  const start = useCallback(() => {
    started.current = true;
    tell(latest.current);
  }, [tell]);

  const flagsWanted = useFlagClientWanted();
  useEffect(() => {
    if (flagsWanted) start();
  }, [flagsWanted, start]);
  useWhenIdle(start, IDLE_TIMEOUT_MS.SESSION_REPLAY);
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
      });
  }, IDLE_TIMEOUT_MS.PREFETCH);
}
