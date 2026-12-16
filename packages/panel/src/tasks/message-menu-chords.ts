import {
  APP_COMMAND,
  APP_SHORTCUTS,
  IN_CONTEXT_KEY,
  IN_CONTEXT_SHORTCUTS,
  type ShortcutChord,
} from "@repo/settings/shortcuts";
import type { MenuAction } from "../desktop/action-menu.js";

export const MESSAGE_MENU_CHORD = {
  REACT: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_REACT].chord,
  THREAD: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_THREAD].chord,
  PIN: APP_SHORTCUTS[APP_COMMAND.PIN].chord,
  COPY: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_COPY].chord,
  COPY_LINK: APP_SHORTCUTS[APP_COMMAND.COPY_LINK].chord,
  EDIT: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_EDIT].chord,
  UNREAD: APP_SHORTCUTS[APP_COMMAND.TOGGLE_READ].chord,
  RESOLVE: APP_SHORTCUTS[APP_COMMAND.RESOLVE].chord,
  LATER: APP_SHORTCUTS[APP_COMMAND.REMIND_ME].chord,
  DELETE: APP_SHORTCUTS[APP_COMMAND.DELETE].chord,
} as const satisfies Record<string, ShortcutChord>;

export function keyedIn(
  item: MenuAction | undefined,
  chord: ShortcutChord | undefined,
): MenuAction | undefined {
  return item === undefined ? undefined : { ...item, chord };
}

export function keyedLinks(items: readonly MenuAction[]): MenuAction[] {
  return items.map((item) =>
    item.command === APP_COMMAND.COPY_LINK
      ? { ...item, chord: MESSAGE_MENU_CHORD.COPY_LINK }
      : item,
  );
}
