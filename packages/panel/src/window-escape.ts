import { APP_COMMAND, type AppCommand } from "@repo/settings/shortcuts";
import { isComposingKey } from "@repo/ui/composing-key";
import { useEffect } from "react";
import { runAppCommand } from "./app-commands.js";

const ESCAPE_LAYERS: readonly AppCommand[] = [
  APP_COMMAND.CLOSE_COMMENT,
  APP_COMMAND.CLEAR_SELECTION,
  APP_COMMAND.EXIT_SETTINGS,
  APP_COMMAND.EXIT_VERSION_HISTORY,
  APP_COMMAND.EXIT_FULL_SCREEN,
  APP_COMMAND.CLOSE_THREAD,
  APP_COMMAND.EXIT_AGENT_THREADS,
];

export function useWindowEscape(cancelSignIn: (() => void) | undefined): void {
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isComposingKey(event) || event.defaultPrevented) return;

      if (cancelSignIn !== undefined) {
        cancelSignIn();

        return;
      }

      ESCAPE_LAYERS.some((command) => runAppCommand(command));
    };

    window.addEventListener("keydown", handleKey);

    return () => window.removeEventListener("keydown", handleKey);
  }, [cancelSignIn]);
}
