import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  APP_SETTING_FIELDS,
  APP_SETTING_SCHEMA,
  type SettingsRowsInput,
  settingsScopeChanged,
  settingVisible,
} from "@repo/settings";
import { SETTINGS_VIEW, type SettingsView } from "@repo/settings/settings-views";
import type {
  AppSettingField,
  AppSettingsView,
  AppSettingValue,
  SettingsResetScope,
} from "@repo/settings/wire";
import { appSettingsView, SETTINGS_RESET_SCOPE } from "@repo/settings/wire";
import { BUTTON_VARIANT, Button, IconButton, STATUS_TONE } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { actFailureWords, KEPT, type Kept, notKept } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useToast } from "../toast.js";
import { keepWrite, type RowDoors, type UndoWrite } from "../undo-stack.js";
import { appStateIn, selectAppSettingsView } from "../use-app-state.js";
import type { SettingsWrites } from "./writes.js";

const RESET_NOTES = {
  [SETTINGS_RESET_SCOPE.APPEARANCE]: "Appearance settings reset",
} as const satisfies Record<SettingsResetScope, string>;

const RESET_LABEL = "Reset to defaults";

const UNDO_REFUSED_NOTE = "The settings could not be put back. Try again.";

const REDO_REFUSED_NOTE = "The settings could not be reset again. Try again.";

type HeldSetting = readonly [AppSettingField, AppSettingValue<AppSettingField>];

interface ResetField {
  readonly field: AppSettingField;
  readonly before: AppSettingValue<AppSettingField>;
  readonly after: AppSettingValue<AppSettingField>;
}

interface SettingsReset {
  readonly changed: readonly ResetField[];
  readonly writes: SettingsWrites;
}

type ResetAnswer =
  | { readonly kept: true }
  | { readonly kept: false; readonly cause: unknown; readonly note: string };

const RESET_KEPT: ResetAnswer = { kept: true };

function sameSetting(
  a: AppSettingValue<AppSettingField>,
  b: AppSettingValue<AppSettingField>,
): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function changedBy(
  before: AppSettingsView,
  after: AppSettingsView,
  scope: SettingsResetScope,
): readonly ResetField[] {
  return APP_SETTING_FIELDS.flatMap((field): ResetField[] => {
    if (APP_SETTING_SCHEMA[field].resetScope !== scope) return [];
    // SAFETY: the value is the one this field holds, read from the settings by the field.
    const was = before[field];
    // SAFETY: as above, from the settings the reset left.
    const now = after[field];

    return sameSetting(was, now) ? [] : [{ field, before: was, after: now }];
  });
}

function standing(
  settings: AppSettingsView | undefined,
  changed: readonly ResetField[],
  side: Exclude<keyof ResetField, "field">,
): readonly ResetField[] {
  if (settings === undefined) return [];

  return changed.filter((each) => sameSetting(settings[each.field], each[side]));
}

function writeBack(writes: SettingsWrites, held: readonly HeldSetting[]): Promise<Kept> {
  return held.reduce<Promise<Kept>>(
    (before, [field, value]) =>
      before.then((taken) =>
        taken.kept
          ? writes
              .setting(field, value)
              .then(
                (result) =>
                  result.status === ACTION_RESULT_STATUS.ACCEPTED ? KEPT : notKept(result),
                notKept,
              )
          : taken,
      ),
    Promise.resolve(KEPT),
  );
}

const resetWrite = (
  scope: SettingsResetScope,
): UndoWrite<
  AppSettingsView | undefined,
  SettingsReset,
  SettingsReset,
  typeof ACT_KIND.SETTINGS_RESET,
  ResetAnswer
> => ({
  words: RESET_NOTES[scope],
  glyph: GLYPH.GO_BACK,
  unmasked: () => true,
  kind: ACT_KIND.SETTINGS_RESET,
  read: (_settings, reset) => reset,
  act: (send, { changed }, settings) => {
    const due = standing(settings, changed, "before").map(({ field }) => field);

    const kept = APP_SETTING_FIELDS.filter(
      (field) => APP_SETTING_SCHEMA[field].resetScope === scope && !due.includes(field),
    );

    return send({ scope, kept }).then(
      (result): ResetAnswer =>
        result.status === ACTION_RESULT_STATUS.ACCEPTED
          ? RESET_KEPT
          : { kept: false, cause: result, note: REDO_REFUSED_NOTE },
      (cause: unknown): ResetAnswer => ({ kept: false, cause: cause, note: REDO_REFUSED_NOTE }),
    );
  },
  undo: (_send, { changed, writes }, settings) =>
    writeBack(
      writes,
      standing(settings, changed, "after").map(({ field, before }): HeldSetting => [field, before]),
    ).then(
      (taken): ResetAnswer =>
        taken.kept ? RESET_KEPT : { kept: false, cause: taken.cause, note: UNDO_REFUSED_NOTE },
    ),
  holds: (settings, { changed }) => standing(settings, changed, "after").length > 0,
  undone: (settings, { changed }) => standing(settings, changed, "before").length > 0,
  refused: (answer) => (answer.kept ? undefined : answer.note),
  surface: FAILURE_SURFACE.SETTINGS_RESET,
});

function ResetPageButton({
  scope,
  settings,
  writes,
  rows,
  more,
}: {
  scope: SettingsResetScope;
  settings: AppSettingsView;
  writes: SettingsWrites;
  rows: SettingsRowsInput;
  more: string | undefined;
}): React.JSX.Element {
  const toast = useToast();
  const client = useQueryClient();

  const now = () => {
    const state = appStateIn(client);

    return state === undefined ? undefined : selectAppSettingsView(state);
  };

  const doors: RowDoors<AppSettingsView | undefined, typeof ACT_KIND.SETTINGS_RESET> = {
    rows: now,
    send: ({ scope, kept }) => writes.reset(scope, kept),
  };

  const reset = (asked: SettingsResetScope): Promise<ActionResult> => {
    const before = settings;

    const unseen = APP_SETTING_FIELDS.filter(
      (field) => APP_SETTING_SCHEMA[field].resetScope === asked && !settingVisible(field, rows),
    );

    const keep = keepWrite(resetWrite(asked), doors);

    return writes.reset(asked, unseen).then((result) => {
      if (result.status !== ACTION_RESULT_STATUS.ACCEPTED) {
        toast({
          words: result.reason,
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.SETTINGS_RESET, cause: result },
        });

        return result;
      }

      const changed = changedBy(before, appSettingsView(result.settings), asked).filter(
        ({ field }) => !unseen.includes(field),
      );

      keep({ changed, writes });

      return result;
    });
  };

  const busy = useIsMutating({ mutationKey: actMutation(ACT_KIND.SETTINGS_RESET).mutationKey }) > 0;

  const run = (asked: SettingsResetScope) => {
    void reset(asked).catch((cause: unknown) =>
      toast({
        words: actFailureWords(cause),
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.SETTINGS_RESET, cause: cause },
      }),
    );
  };

  if (more !== undefined) {
    return (
      <IconButton
        variant={BUTTON_VARIANT.QUIET}
        icon={<GLYPH.GO_BACK />}
        label={RESET_LABEL}
        busy={busy}
        busyLabel="Resetting"
        onClick={() => run(scope)}
      />
    );
  }

  return (
    <Button
      variant={BUTTON_VARIANT.QUIET}
      icon={<GLYPH.GO_BACK />}
      busy={busy}
      busyLabel="Resetting"
      onClick={() => run(scope)}
    >
      {RESET_LABEL}
    </Button>
  );
}

const PAGE_RESET: Partial<Record<SettingsView, SettingsResetScope>> = {
  [SETTINGS_VIEW.APPEARANCE]: SETTINGS_RESET_SCOPE.APPEARANCE,
};

export function pageResetControl(
  view: SettingsView,
  settings: AppSettingsView | undefined,
  writes: SettingsWrites,
  rows: SettingsRowsInput | undefined,
  more?: string | undefined,
): React.JSX.Element | undefined {
  const scope = PAGE_RESET[view];

  if (scope === undefined) return undefined;

  if (!settings || !rows || !settingsScopeChanged(settings, scope, rows)) return undefined;

  return (
    <ResetPageButton
      key={scope}
      scope={scope}
      settings={settings}
      writes={writes}
      rows={rows}
      more={more}
    />
  );
}
