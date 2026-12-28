import { SETTINGS_VIEW, type SettingsView } from "@repo/settings/settings-views";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import { cn, IconButton, SETTINGS_ROWS_LOOK, type SettingsRowsLook, Tooltip } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { PLACE_LIST, PLACE_SPLIT } from "./place-columns.js";

const SHEET = "mt-ui-12 rounded-t-dialog border-t border-card-edge bg-ground *:rounded-t-dialog";

export interface SettingsLook {
  readonly split: string;
  readonly list: string;
}

export function settingsLook(room: ShellRoom, arrived: boolean): SettingsLook {
  if (room !== SHELL_ROOM.NARROW) return { split: PLACE_SPLIT, list: PLACE_LIST };

  return {
    split: cn(PLACE_SPLIT, SHEET, arrived && "animate-sheet-rise"),
    list: cn(PLACE_LIST, "bg-ground"),
  };
}

const PHONE_ROWS_PAGES: ReadonlySet<SettingsView> = new Set([
  SETTINGS_VIEW.AGENTS,
  SETTINGS_VIEW.WORKSPACE,
]);

export function settingsRowsLook(room: ShellRoom, view: SettingsView): SettingsRowsLook {
  return room === SHELL_ROOM.NARROW && PHONE_ROWS_PAGES.has(view)
    ? SETTINGS_ROWS_LOOK.PHONE
    : SETTINGS_ROWS_LOOK.PAGE;
}

export function SettingsClose({ onClose }: { onClose: () => void }): React.JSX.Element {
  return (
    <Tooltip label="Close" keys={commandKeys(APP_COMMAND.EXIT_SETTINGS)}>
      <IconButton icon={<GLYPH.CLOSE />} label="Close" onClick={onClose} />
    </Tooltip>
  );
}
