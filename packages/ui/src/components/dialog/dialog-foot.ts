import type { ShortcutChord } from "@repo/settings/shortcuts";
import { createContext, type RefObject, useContext } from "react";

export const DIALOG_FOOT = [
  "flex min-w-0 shrink-0 items-center gap-dialog-action-gap mt-3 [&[hidden]]:hidden",
  "in-data-[size=confirm]:-mx-dialog-inset in-data-[size=confirm]:-mb-dialog-inset in-data-[size=confirm]:border-t in-data-[size=confirm]:border-border in-data-[size=confirm]:p-ui-12",
  "in-data-[size=wide]:-mx-dialog-inset in-data-[size=wide]:-mb-dialog-inset in-data-[size=wide]:border-t in-data-[size=wide]:border-border in-data-[size=wide]:p-ui-12",
  "in-data-[size=split]:-mx-dialog-inset in-data-[size=split]:-mb-dialog-inset in-data-[size=split]:border-t in-data-[size=split]:border-border in-data-[size=split]:p-ui-12",
].join(" ");

export const DIALOG_ANSWERS =
  "ml-auto flex shrink-0 gap-dialog-action-gap [&>.ui-button]:min-w-dialog-action";

export const DialogReplayUnmasked = createContext(false);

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
