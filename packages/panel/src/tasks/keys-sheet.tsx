import {
  FILES_CHANGED_KEY,
  FILES_CHANGED_SHORTCUT_GROUPS,
  FILES_CHANGED_SHORTCUTS,
  type ShortcutChord,
  shortcutMatches,
} from "@repo/settings/shortcuts";
import {
  Button,
  DIALOG_SIZE,
  Dialog,
  SCROLL_SIZE,
  ScrollArea,
  SETTINGS_ROW_DENSITY,
  SettingsRow,
  SettingsSection,
  Shortcut,
} from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useRef } from "react";

/**
 * keys-sheet.tsx -- the sheet `?` opens over a view that answers keys of its own (Files changed, the Inbox feed): every one of the view's keys under its group, as stage-cli's sheet lists its own.
 *
 * Each view hands the keys from the table its own handler matches a press
 * against, so the sheet lists exactly the keys that answer. Each group is
 * drawn as the Keyboard shortcuts page draws one, `@repo/ui`'s
 * `SettingsSection` with a list row for each key and its chord drawn as
 * every chord is (`Shortcut`), so a key reads the same on the sheet and on
 * the page.
 *
 * The card stands at the wide measure, so each row keeps its chord on the
 * line beside its name, as the page does, rather than dropping it below.
 *
 * The sheet is a `Dialog`, so it holds the keyboard while it stands: Escape,
 * Done, a press on the dimmed window, or `?` again puts it away and hands the
 * focus back inside the view, where the keys answer again.
 */

/** What the sheet says. */
const SHEET_WORDS = {
  TITLE: "Keyboard shortcuts",
  DONE: "Done",
} as const;

/** One key the sheet lists: what it does, and its chord. */
export interface SheetKey {
  readonly label: string;
  readonly chord: ShortcutChord;
}

/** One group of keys under its title. */
export interface SheetGroup {
  readonly title: string;
  readonly keys: readonly SheetKey[];
}

/** The sheet `?` opens: `groups`, each under its title; a press of `closer` (the `?` that opened it) puts it away. */
export function KeysSheet({
  open,
  groups,
  closer,
  onDismiss,
}: {
  /** Whether the sheet stands; falling, it fades out. */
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
      replayUnmasked
      initialFocus={done}
      onDismiss={onDismiss}
      onKeyDown={(event) => {
        // `?` puts the sheet away as it opened it, as stage-cli's does.
        if (!shortcutMatches(closer, event)) return;
        event.preventDefault();
        onDismiss();
      }}
      actions={
        <Button ref={done} onClick={onDismiss}>
          <ReplayUnmask>{SHEET_WORDS.DONE}</ReplayUnmask>
        </Button>
      }
    >
      <ScrollArea size={SCROLL_SIZE.CONTENT}>
        <div className="flex flex-col gap-page-section-gap">
          {groups.map((group) => (
            <SettingsSection key={group.title} title={group.title}>
              {group.keys.map((key) => (
                <SettingsRow key={key.label} density={SETTINGS_ROW_DENSITY.LIST} label={key.label}>
                  {() => <Shortcut value chord={key.chord} spoken />}
                </SettingsRow>
              ))}
            </SettingsSection>
          ))}
        </div>
      </ScrollArea>
    </Dialog>
  );
}

/** Files changed's keys, in its table's groups. */
const FILES_CHANGED_GROUPS: readonly SheetGroup[] = FILES_CHANGED_SHORTCUT_GROUPS.map((group) => ({
  title: group.title,
  keys: group.keys.map((key) => FILES_CHANGED_SHORTCUTS[key]),
}));

/** The sheet `?` opens inside Files changed. */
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
