import type { ShortcutChord } from "@repo/settings/shortcuts";
import { createContext, type RefObject, useContext } from "react";

export const DIALOG_FOOT =
  "flex min-w-0 shrink-0 items-center gap-dialog-action-gap px-ui-4 pt-ui-8 pb-ui-4 [&>.ui-text]:pl-ui-16 [&[hidden]]:hidden";

export const DIALOG_ANSWERS =
  "ml-auto flex shrink-0 gap-dialog-action-gap [&>.ui-button[data-variant=outline]]:bg-background";

export const ALERT_ANSWERS =
  "room-narrow:ml-0 room-narrow:flex-1 room-narrow:flex-wrap room-narrow:[&>.ui-button]:flex-1";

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
