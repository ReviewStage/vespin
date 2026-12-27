import { LIVE_READ } from "@repo/features/live-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef } from "react";
import { useLeavePage } from "./leave-page.js";

export const ROLE_LABEL = "Role";

export function heldMembers(workspaceId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.WORKSPACE_MEMBERS][workspaceId];
}

export function heldInvitations(workspaceId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.WORKSPACE_INVITATIONS][workspaceId];
}

export function useBackWhenGone(gone: boolean): () => void {
  const router = useRouter();
  const leavePage = useLeavePage();
  const left = useRef(false);

  const leave = useCallback(() => {
    if (left.current) return;
    left.current = true;

    leavePage(() => {
      if (router.canGoBack()) router.back();
    });
  }, [router, leavePage]);

  useEffect(() => {
    if (gone) leave();
  }, [gone, leave]);

  return leave;
}
