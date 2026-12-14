import { APP_COMMAND } from "@repo/settings/shortcuts";
import { COMMAND_REACH, useAppCommand } from "../app-commands.js";

export interface FocusSteps {
  readonly back: (() => void) | undefined;
  readonly forward: (() => void) | undefined;
}

function heldBy(run: (() => void) | undefined, holds: () => boolean): (() => void) | undefined {
  return run === undefined ? undefined : () => (holds() ? run() : undefined);
}

export function useFocusSteps({ back, forward }: FocusSteps, holds: () => boolean): void {
  useAppCommand(APP_COMMAND.BACK, heldBy(back, holds), holds, COMMAND_REACH.NOT_SWIPED);
  useAppCommand(APP_COMMAND.FORWARD, heldBy(forward, holds), holds, COMMAND_REACH.NOT_SWIPED);
  useAppCommand(APP_COMMAND.PREVIOUS_INBOX_ITEM, heldBy(back, holds), holds);
  useAppCommand(APP_COMMAND.NEXT_INBOX_ITEM, heldBy(forward, holds), holds);
}
