import { SEARCH_FOUND_KIND, type SearchFoundKind } from "@repo/features/search-found-model";
import {
  type RecentOpened,
  recentKeptSchema,
  withOpened,
} from "@repo/features/search-recent-model";
import { Schema } from "effect";
import { useCallback, useEffect, useRef } from "react";
import { ROUTED_PLACE, useWindowPlace } from "../places/routed-places.js";
import { keptKey, useKept } from "../use-kept.js";

const KEPT_RECENT = keptKey("app.searchRecent", Schema.fromJsonString(recentKeptSchema));

const KEPT_RECENT_OWNER = keptKey("app.searchRecentOwner", Schema.String);

const NO_OWNER = "";

const NONE_OPENED: readonly RecentOpened[] = [];

export interface OpenedNow {
  readonly accountId: string | undefined;
  readonly workspaceId: string | undefined;
  readonly taskId: string | undefined;
  readonly itemId: string | undefined;
  readonly agentPageId: string | undefined;
  readonly agentTabId: string | undefined;
}

export interface SearchRecent {
  readonly kept: readonly RecentOpened[];
  readonly onClear: () => void;
}

function useKeepOpened(
  kind: SearchFoundKind,
  id: string | undefined,
  workspaceId: string | undefined,
  change: (changed: (kept: readonly RecentOpened[]) => readonly RecentOpened[]) => void,
): void {
  useEffect(() => {
    if (id === undefined || workspaceId === undefined) return;
    change((kept) => withOpened(kept, { kind, id, workspaceId }));
  }, [kind, id, workspaceId, change]);
}

function useForgetOnAccountChange(accountId: string | undefined, forget: () => void): void {
  const [owner, keepOwner] = useKept(KEPT_RECENT_OWNER, NO_OWNER);
  const signedIn = useRef(accountId);

  useEffect(() => {
    const was = signedIn.current;
    signedIn.current = accountId;

    if (accountId === undefined) {
      if (was === undefined) return;
      forget();
      keepOwner(NO_OWNER);

      return;
    }

    if (owner === accountId) return;

    if (owner !== NO_OWNER) forget();
    keepOwner(accountId);
  }, [accountId, owner, forget, keepOwner]);
}

export function useSearchRecent(now: OpenedNow): SearchRecent {
  const [kept, keep, change] = useKept(KEPT_RECENT, NONE_OPENED);
  const forget = useCallback(() => keep(NONE_OPENED), [keep]);
  useForgetOnAccountChange(now.accountId, forget);
  const taskShown = useWindowPlace().place === ROUTED_PLACE.TASK;
  useKeepOpened(
    SEARCH_FOUND_KIND.TASKS,
    taskShown ? now.taskId : undefined,
    now.workspaceId,
    change,
  );
  useKeepOpened(SEARCH_FOUND_KIND.INBOX, now.itemId, now.workspaceId, change);
  useKeepOpened(
    SEARCH_FOUND_KIND.AGENTS,
    now.agentPageId ?? (taskShown ? now.agentTabId : undefined),
    now.workspaceId,
    change,
  );

  return { kept, onClear: forget };
}
