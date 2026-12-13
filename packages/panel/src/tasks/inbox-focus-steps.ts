import { APP_COMMAND } from "@repo/settings/shortcuts";
import { useAppCommand } from "../app-commands.js";

export interface FocusSteps {
  readonly shown: boolean;
  readonly back: (() => void) | undefined;
  readonly forward: (() => void) | undefined;
}

const STAY = (): void => undefined;

function heldBy(run: (() => void) | undefined, holds: () => boolean): (() => void) | undefined {
  return run === undefined ? undefined : () => (holds() ? run() : undefined);
}

export function useFocusSteps({ shown, back, forward }: FocusSteps, holds: () => boolean): void {
  const stepBack = shown ? heldBy(back, holds) : undefined;
  const stepForward = shown ? heldBy(forward, holds) : undefined;
  const stay = shown ? STAY : undefined;

  useAppCommand(APP_COMMAND.BACK, stepBack, holds);
  useAppCommand(APP_COMMAND.FORWARD, stepForward, holds);
  useAppCommand(APP_COMMAND.PREVIOUS_INBOX_ITEM, stepBack ?? stay, holds);
  useAppCommand(APP_COMMAND.NEXT_INBOX_ITEM, stepForward ?? stay, holds);
}
