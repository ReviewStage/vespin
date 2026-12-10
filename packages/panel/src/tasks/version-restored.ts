import { VERSION_HISTORY_WORDS } from "@repo/features/description-history-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { PortActKind } from "@repo/host/contract";
import { STATUS_TONE } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { Kept } from "../act.js";
import type { ToastNotice } from "../toast.js";
import { TOAST_ONLY_UNDO, toastOnlyUndo, type UndoWrite } from "../undo-stack.js";

export const VERSION_RESTORE = {
  words: VERSION_HISTORY_WORDS.RESTORED,
  refused: (undone) => (undone.kept ? undefined : VERSION_HISTORY_WORDS.UNDO_REFUSED),
  surface: FAILURE_SURFACE.DESCRIPTION_RESTORE,
} satisfies Pick<
  UndoWrite<unknown, unknown, unknown, PortActKind, Kept>,
  "words" | "refused" | "surface"
>;

export function sayRestored(
  toast: (notice: ToastNotice) => void,
  undo: (() => Promise<Kept>) | undefined,
): void {
  if (undo === undefined) {
    toast({
      replayUnmasked: true,
      words: VERSION_RESTORE.words,
      tone: STATUS_TONE.COMPLETE,
      glyph: GLYPH.HISTORY,
    });

    return;
  }

  toast({
    glyph: GLYPH.HISTORY,
    ...toastOnlyUndo(TOAST_ONLY_UNDO.VERSION_RESTORE, VERSION_RESTORE.words, () => {
      undo().then((undone) => {
        const words = VERSION_RESTORE.refused(undone);

        if (words === undefined || undone.kept) return;
        toast({
          replayUnmasked: true,
          words,
          failure: { surface: VERSION_RESTORE.surface, cause: undone.cause },
          tone: STATUS_TONE.DANGER,
        });
      });
    }),
  });
}
