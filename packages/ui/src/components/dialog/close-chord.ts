import { APP_COMMAND, APP_SHORTCUTS, shortcutMatches } from "@repo/settings/shortcuts";
import { isComposingKey } from "../../composing-key.js";

export function closesCard(event: React.KeyboardEvent): boolean {
  return (
    !isComposingKey(event) && shortcutMatches(APP_SHORTCUTS[APP_COMMAND.CLOSE_TAB].chord, event)
  );
}
