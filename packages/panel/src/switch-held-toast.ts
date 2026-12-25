import type { AppStateSnapshot } from "@repo/host/app-state";
import { STATUS_TONE, UpdateIcon } from "@repo/ui";
import { useEffect } from "react";
import { useToast } from "./toast.js";
import { useAppStateSlice } from "./use-app-state.js";

const SWITCH_HELD_SUBJECT = "switch-held";

const SWITCH_HELD_WORDS = "Update waiting on offline changes";

const selectSwitchHeld = (state: AppStateSnapshot): boolean => state.run.switchHeld === true;

export function useSwitchHeldToast(): void {
  const toast = useToast();
  const held = useAppStateSlice(selectSwitchHeld) === true;
  useEffect(() => {
    if (!held) return;
    toast({
      words: SWITCH_HELD_WORDS,
      tone: STATUS_TONE.ATTENTION,
      glyph: UpdateIcon,
      subject: SWITCH_HELD_SUBJECT,
      persists: true,
    });
  }, [toast, held]);
}
