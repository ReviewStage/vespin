import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { RetryIcon, STATUS_TONE } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { pressMutation } from "./act-mutations.js";
import { appPlatform } from "./app-platform.js";
import { useToast, useWithdrawToast } from "./toast.js";
import { useAppStateSlice } from "./use-app-state.js";

const SYNC_WAITING_SUBJECT = "sync-waiting";

const SYNC_WAITING_WORDS = {
  TITLE: "Instant sync changed",
  RESTART_DETAIL: "Restart to apply it.",
  RELOAD_DETAIL: "Reload to apply it.",
  RESTART: "Restart",
  RELOAD: "Reload",
} as const;

function selectSyncWaiting(state: AppStateSnapshot): boolean {
  return state.syncWaiting === true;
}

export function useSyncWaitingToast(): void {
  const toast = useToast();
  const withdraw = useWithdrawToast();
  const { mutate: relaunch } = useMutation(pressMutation(ACT_KIND.UPDATE_RELAUNCH));
  const waiting = useAppStateSlice(selectSyncWaiting) === true;

  useEffect(() => {
    if (!waiting) return;
    const restarts = appPlatform().restarts === true;

    toast({
      words: SYNC_WAITING_WORDS.TITLE,
      detail: restarts ? SYNC_WAITING_WORDS.RESTART_DETAIL : SYNC_WAITING_WORDS.RELOAD_DETAIL,
      tone: STATUS_TONE.ATTENTION,
      glyph: RetryIcon,
      replayUnmasked: true,
      subject: SYNC_WAITING_SUBJECT,
      persists: true,
      action: {
        label: restarts ? SYNC_WAITING_WORDS.RESTART : SYNC_WAITING_WORDS.RELOAD,
        onPress: restarts ? () => relaunch() : () => location.reload(),
        replayUnmasked: true,
      },
    });

    return () => withdraw(SYNC_WAITING_SUBJECT);
  }, [toast, withdraw, relaunch, waiting]);
}
