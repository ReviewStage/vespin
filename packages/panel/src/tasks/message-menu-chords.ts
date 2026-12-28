import {
  APP_COMMAND,
  IN_CONTEXT_KEY,
  IN_CONTEXT_SHORTCUTS,
  type ShortcutChord,
} from "@repo/settings/shortcuts";
import type { MenuAction } from "../desktop/action-menu.js";

export const MESSAGE_MENU_CHORD = {
  REACT: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_REACT].chord,
  THREAD: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_THREAD].chord,
  FORWARD: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_FORWARD].chord,
  PIN: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_PIN].chord,
  COPY: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_COPY].chord,
  COPY_LINK: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_COPY_LINK].chord,
  EDIT: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_EDIT].chord,
  UNREAD: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_UNREAD].chord,
  RESOLVE: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_RESOLVE].chord,
  LATER: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_LATER].chord,
  DELETE: IN_CONTEXT_SHORTCUTS[IN_CONTEXT_KEY.MESSAGE_DELETE].chord,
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
