import {
  FILES_CHANGED_KEY,
  FILES_CHANGED_SHORTCUT_GROUPS,
  FILES_CHANGED_SHORTCUTS,
  type ShortcutChord,
  shortcutKeys,
  shortcutMatches,
} from "@repo/settings/shortcuts";
import {
  DIALOG_SIZE,
  Dialog,
  DialogActions,
  SCROLL_SIZE,
  ScrollArea,
  SETTINGS_ROW_DENSITY,
  SettingsRow,
  SettingsSection,
  Shortcut,
} from "@repo/ui";
import { useRef } from "react";

const SHEET_WORDS = {
  TITLE: "Keyboard shortcuts",
} as const;

interface SheetKey {
  readonly label: string;
  readonly chord: ShortcutChord;
}

export interface SheetGroup {
  readonly title: string;
  readonly keys: readonly SheetKey[];
}

export function KeysSheet({
  open,
  groups,
  closer,
  onDismiss,
}: {
  open: boolean;
  groups: readonly SheetGroup[];
  closer: ShortcutChord;
  onDismiss: () => void;
}): React.JSX.Element {
  const done = useRef<HTMLButtonElement>(null);

  return (
    <Dialog
      open={open}
      title={SHEET_WORDS.TITLE}
      size={DIALOG_SIZE.WIDE}
      initialFocus={done}
      onDismiss={onDismiss}
      onKeyDown={(event) => {
        if (!shortcutMatches(closer, event)) return;
        event.preventDefault();
        onDismiss();
      }}
      actions={<DialogActions doneRef={done} onDone={onDismiss} />}
    >
      <ScrollArea size={SCROLL_SIZE.CONTENT}>
        <div className="flex flex-col gap-page-section-gap">
          {groups.map((group) => (
            <SettingsSection key={group.title} title={group.title}>
              {group.keys.map((key) => (
                <SettingsRow key={key.label} density={SETTINGS_ROW_DENSITY.LIST} label={key.label}>
                  {() => <Shortcut value keys={shortcutKeys(key.chord)} spoken />}
                </SettingsRow>
              ))}
            </SettingsSection>
          ))}
        </div>
      </ScrollArea>
    </Dialog>
  );
}

const FILES_CHANGED_GROUPS: readonly SheetGroup[] = FILES_CHANGED_SHORTCUT_GROUPS.map((group) => ({
  title: group.title,
  keys: group.keys.map((key) => FILES_CHANGED_SHORTCUTS[key]),
}));

export function FilesChangedKeysSheet({
  open,
  onDismiss,
}: {
  open: boolean;
  onDismiss: () => void;
}): React.JSX.Element {
  return (
    <KeysSheet
      open={open}
      groups={FILES_CHANGED_GROUPS}
      closer={FILES_CHANGED_SHORTCUTS[FILES_CHANGED_KEY.SHOW_SHORTCUTS].chord}
      onDismiss={onDismiss}
    />
  );
}
