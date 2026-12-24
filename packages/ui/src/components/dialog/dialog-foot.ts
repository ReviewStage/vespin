import type { ShortcutChord } from "@repo/settings/shortcuts";
import { createContext, type RefObject, useContext } from "react";

export interface DialogChordAct {
  current: { readonly chord: ShortcutChord; readonly press: () => void } | undefined;
}

export const DialogChordContext = createContext<DialogChordAct | undefined>(undefined);

export interface FootClaim {
  withdraw: () => boolean;
  focus: RefObject<HTMLElement | null>;
  busy: boolean;
  refused: boolean;
}

export interface DialogFoot {
  slot: HTMLElement | null;
  claim: (claim: FootClaim) => () => void;
}

export const DialogFootContext = createContext<DialogFoot | undefined>(undefined);

export function useDialogFoot(): DialogFoot | undefined {
  return useContext(DialogFootContext);
}
