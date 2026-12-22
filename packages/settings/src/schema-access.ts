import type { ProductSettingValue } from "@repo/features/analytics";
import { isRecord, isWireString, type UnparsedWireValue } from "@repo/wire";
import type { AppSettingId, DescribedSetting } from "@repo/wire/app-settings";
import { Array as Arr } from "effect";
import type { ExperimentChoices } from "./experiments.js";
import { introsSeenUnion } from "./intros.js";
import { APP_SETTING_SCHEMA } from "./schema.js";
import type {
  AppSettingReader,
  SettingControl,
  SettingGuardResult,
  SettingOption,
  SettingSection,
  SettingSwitch,
  SettingsPage,
  SettingsResetScope,
  SettingsVisibility,
  StoredSettingValue,
} from "./schema-types.js";
import { SETTING_ROWS } from "./schema-types.js";
import { tipsSeenUnion } from "./tips.js";

type GuardValue<Definition> = Definition extends {
  guard(value: UnparsedWireValue): SettingGuardResult<infer Value>;
}
  ? Value
  : never;

export type AppSettingField = keyof typeof APP_SETTING_SCHEMA;

export type AppSettingValue<Field extends AppSettingField> = GuardValue<
  (typeof APP_SETTING_SCHEMA)[Field]
>;

export type StoredAppSettings = {
  [Field in AppSettingField as undefined extends AppSettingValue<Field>
    ? never
    : Field]: AppSettingValue<Field>;
} & {
  [Field in AppSettingField as undefined extends AppSettingValue<Field>
    ? Field
    : never]?: AppSettingValue<Field>;
};

export const APP_SETTING_FIELDS = Object.keys(APP_SETTING_SCHEMA)
  .filter((field): field is AppSettingField => field in APP_SETTING_SCHEMA)
  .sort((left, right) => APP_SETTING_SCHEMA[left].order - APP_SETTING_SCHEMA[right].order);

export function isAppSettingField(value: UnparsedWireValue): value is AppSettingField {
  return isWireString(value) && value in APP_SETTING_SCHEMA;
}

export const DIFF_DISPLAY_FIELDS = [
  APP_SETTING_SCHEMA.lineNumbers.field,
  APP_SETTING_SCHEMA.wordWrap.field,
  APP_SETTING_SCHEMA.diffLayout.field,
  APP_SETTING_SCHEMA.diffIndicators.field,
  APP_SETTING_SCHEMA.inlineDiff.field,
  APP_SETTING_SCHEMA.diffBackgrounds.field,
  APP_SETTING_SCHEMA.diffDarkTheme.field,
  APP_SETTING_SCHEMA.diffLightTheme.field,
  APP_SETTING_SCHEMA.diffFont.field,
  APP_SETTING_SCHEMA.diffLigatures.field,
  APP_SETTING_SCHEMA.diffMinimizeComments.field,
] as const satisfies readonly AppSettingField[];

export type DiffDisplayField = (typeof DIFF_DISPLAY_FIELDS)[number];

export const ACCOUNT_PREFERENCE_FIELDS = [
  APP_SETTING_SCHEMA.linkOpen.field,
  APP_SETTING_SCHEMA.pullRequestOpen.field,
  APP_SETTING_SCHEMA.agentEnter.field,
  APP_SETTING_SCHEMA.commitAuthor.field,
  APP_SETTING_SCHEMA.agentPermissionMode.field,
  APP_SETTING_SCHEMA.workingStyle.field,
  APP_SETTING_SCHEMA.setupFinished.field,
  APP_SETTING_SCHEMA.setupPlace.field,
  APP_SETTING_SCHEMA.soundWhen.field,
  APP_SETTING_SCHEMA.completionSound.field,
  APP_SETTING_SCHEMA.askSound.field,
  APP_SETTING_SCHEMA.voice.field,
  APP_SETTING_SCHEMA.turnNotifications.field,
  APP_SETTING_SCHEMA.onboardingSurvey.field,
  APP_SETTING_SCHEMA.introsSeen.field,
  APP_SETTING_SCHEMA.tipsSeen.field,
  APP_SETTING_SCHEMA.githubWakesOff.field,
  APP_SETTING_SCHEMA.newAgentServersOff.field,
  APP_SETTING_SCHEMA.workspaceOrder.field,
  APP_SETTING_SCHEMA.inbox.field,
  ...DIFF_DISPLAY_FIELDS,
] as const satisfies readonly AppSettingField[];

export type AccountPreferenceField = (typeof ACCOUNT_PREFERENCE_FIELDS)[number];

export const WORKSPACE_PREFERENCE_FIELDS = [
  APP_SETTING_SCHEMA.agentPermissionMode.field,
  APP_SETTING_SCHEMA.workingStyle.field,
  APP_SETTING_SCHEMA.voice.field,
] as const satisfies readonly AccountPreferenceField[];

export type AccountPreferences = Partial<Pick<StoredAppSettings, AccountPreferenceField>>;

const SHARED_PREFERENCE_FIELDS = [] as const satisfies readonly AccountPreferenceField[];

const ACCOUNT_PREFERENCE_FIELD_SET: ReadonlySet<string> = new Set(ACCOUNT_PREFERENCE_FIELDS);

const SHARED_PREFERENCE_FIELD_SET: ReadonlySet<string> = new Set(SHARED_PREFERENCE_FIELDS);

const OWN_PART_FIELDS = ACCOUNT_PREFERENCE_FIELDS;

type OwnPartField = (typeof OWN_PART_FIELDS)[number];

const PREFERENCE_SOURCE = {
  STORED: "stored",
  WIRE: "wire",
} as const;

type PreferenceSource = (typeof PREFERENCE_SOURCE)[keyof typeof PREFERENCE_SOURCE];

function parseAccountPreferences(
  value: UnparsedWireValue,
  fields: ReadonlySet<string>,
  source: PreferenceSource,
): AccountPreferences | undefined {
  if (!isRecord(value)) return undefined;
  const preferences: Record<string, UnparsedWireValue> = {};

  for (const [field, rawValue] of Object.entries(value)) {
    if (!fields.has(field) || !isAppSettingField(field)) continue;
    const wireValue = rawValue === null ? undefined : rawValue;
    const parsed = APP_SETTING_SCHEMA[field].guard(wireValue);

    if (!parsed.valid) {
      if (source === PREFERENCE_SOURCE.WIRE) return undefined;
      continue;
    }

    // SAFETY: The account-preference guard accepted this value as that setting's stored JSON shape.
    const parsedValue = parsed.value as UnparsedWireValue;

    if (parsedValue !== undefined) {
      preferences[field] = parsedValue;
    }
  }

  return preferences;
}

export function accountPreferencesFromWire(
  value: UnparsedWireValue,
): AccountPreferences | undefined {
  return parseAccountPreferences(value, SHARED_PREFERENCE_FIELD_SET, PREFERENCE_SOURCE.WIRE);
}

export function accountPreferencesFromStored(
  value: UnparsedWireValue,
): AccountPreferences | undefined {
  return parseAccountPreferences(value, ACCOUNT_PREFERENCE_FIELD_SET, PREFERENCE_SOURCE.STORED);
}

export function ownPreferenceFromWire<Field extends OwnPartField>(
  field: Field,
  value: UnparsedWireValue,
): AccountPreferences[Field] {
  const parsed = APP_SETTING_SCHEMA[field].guard(value);

  // SAFETY: the field's own guard read the value as that preference's stored shape.
  return (parsed.valid ? parsed.value : undefined) as AccountPreferences[Field];
}

export type AccountPreferencesParts = { preferences: AccountPreferences } & {
  [Field in OwnPartField]?: NonNullable<AccountPreferences[Field]>;
};

function ownChoices(record: Partial<Record<OwnPartField, UnparsedWireValue>>): AccountPreferences {
  const chosen: Record<string, UnparsedWireValue> = {};

  for (const field of OWN_PART_FIELDS) {
    if (record[field] !== undefined) chosen[field] = record[field];
  }

  return chosen;
}

function sharedOf(preferences: AccountPreferences): AccountPreferences {
  const shared = { ...preferences };

  for (const field of OWN_PART_FIELDS) delete shared[field];

  return shared;
}

function withSeenUnions(
  preferences: AccountPreferences,
  one: AccountPreferences,
  other: AccountPreferences | undefined,
): AccountPreferences {
  const rest = { ...preferences };
  delete rest.introsSeen;
  delete rest.tipsSeen;
  const introsSeen = introsSeenUnion(one.introsSeen, other?.introsSeen);
  const tipsSeen = tipsSeenUnion(one.tipsSeen, other?.tipsSeen);

  return {
    ...rest,
    ...(introsSeen === undefined ? undefined : { introsSeen }),
    ...(tipsSeen === undefined ? undefined : { tipsSeen }),
  };
}

export function accountPreferencesParts(preferences: AccountPreferences): AccountPreferencesParts {
  // SAFETY: `ownChoices` leaves out every own part the record holds no choice for.
  return {
    preferences: sharedOf(preferences),
    ...ownChoices(preferences),
  } as AccountPreferencesParts;
}

export function accountPreferencesFromParts(
  snapshot: Record<string, UnparsedWireValue>,
): AccountPreferences | undefined {
  const shared = accountPreferencesFromWire(snapshot.preferences);

  if (shared === undefined) return undefined;
  const owned: Record<string, UnparsedWireValue> = {};

  for (const field of OWN_PART_FIELDS) owned[field] = ownPreferenceFromWire(field, snapshot[field]);

  return { ...shared, ...ownChoices(owned) };
}

export function snapshotAccountPreferences(
  remote: AccountPreferences,
  sharedWritten: boolean,
  local: AccountPreferences,
): AccountPreferences {
  const shared = sharedWritten ? sharedOf(remote) : sharedOf(local);
  const merged = { ...shared, ...ownChoices(local), ...ownChoices(remote) };

  return withSeenUnions(merged, local, remote);
}

export function accountPreferencesToWrite(
  local: AccountPreferences,
  baseline: AccountPreferences | undefined,
): AccountPreferences {
  const written: Partial<Record<AccountPreferenceField, UnparsedWireValue>> = { ...local };

  for (const field of OWN_PART_FIELDS) {
    if (local[field] === undefined && baseline?.[field] !== undefined) {
      written[field] = APP_SETTING_SCHEMA[field].default;
    }
  }

  // SAFETY: each value is the device's own choice or the preference's default.
  const chosen = written as AccountPreferences;

  return withSeenUnions(chosen, local, baseline);
}

export function accountPreferencesToPush(
  local: AccountPreferences,
  baseline: AccountPreferences | undefined,
): AccountPreferences {
  const written = { ...accountPreferencesToWrite(local, baseline) };

  for (const field of OWN_PART_FIELDS) {
    if (written[field] === baseline?.[field]) delete written[field];
  }

  return written;
}

export function settingFieldForId(id: string): AppSettingField | undefined {
  return APP_SETTING_FIELDS.find((field) =>
    APP_SETTING_SCHEMA[field].ids.some((candidate) => candidate === id),
  );
}

function isDescribedSettingList(
  value: DescribedSetting | readonly DescribedSetting[],
): value is readonly DescribedSetting[] {
  return Arr.isArray(value);
}

function descriptionsFor(
  field: AppSettingField,
  read: AppSettingReader,
): readonly DescribedSetting[] {
  const built = APP_SETTING_SCHEMA[field].describe(read);

  if (built === undefined) return [];

  return isDescribedSettingList(built) ? built : [built];
}

function settingReader(settings: Pick<StoredAppSettings, AppSettingField>): AppSettingReader {
  return (field) => {
    if (!isAppSettingField(field)) return undefined;

    // SAFETY: Every stored value is one of the runtime families a guard answers in.
    return settings[field] as StoredSettingValue;
  };
}

export function describedSettings(
  settings: Pick<StoredAppSettings, AppSettingField>,
): DescribedSetting[] {
  const read = settingReader(settings);

  return APP_SETTING_FIELDS.flatMap((field) => [...descriptionsFor(field, read)]);
}

export function settingLabel(field: AppSettingField): string | undefined {
  return descriptionsFor(field, () => undefined)[0]?.label;
}

export function settingVisible(field: AppSettingField, view: SettingsVisibility): boolean {
  return APP_SETTING_SCHEMA[field].visible?.(view) ?? true;
}

export function settingIdVisible(id: string, view: SettingsVisibility): boolean {
  const field = settingFieldForId(id);

  return field !== undefined && settingVisible(field, view);
}

export interface SettingsRowsInput extends SettingsVisibility {
  settings: Pick<StoredAppSettings, AppSettingField> & { experiments: ExperimentChoices };
}

interface SchemaSettingRow {
  field: AppSettingField;
  entry: DescribedSetting;
  control?: {
    value: string;
    options: readonly SettingOption[];
    search?: string | undefined;
    switch?: SettingSwitch | undefined;
  };
}

function settingControl(field: AppSettingField): SettingControl<StoredSettingValue> | undefined {
  // SAFETY: The control belongs to the field selected, whose stored type this widens to.
  return APP_SETTING_SCHEMA[field].control as SettingControl<StoredSettingValue> | undefined;
}

export function settingRowsForPage(
  page: SettingsPage,
  section: SettingSection,
  view: SettingsRowsInput,
): readonly SchemaSettingRow[] {
  return settingRowsDrawnForPage(page, section, view).flatMap((row) => (row.shown ? [row] : []));
}

export interface DrawnSchemaSettingRow extends SchemaSettingRow {
  readonly shown: boolean;
  readonly revealed: boolean;
}

export function settingRowsDrawnForPage(
  page: SettingsPage,
  section: SettingSection,
  view: SettingsRowsInput,
): readonly DrawnSchemaSettingRow[] {
  const read = settingReader(view.settings);

  return APP_SETTING_FIELDS.flatMap((field): DrawnSchemaSettingRow[] => {
    const definition = APP_SETTING_SCHEMA[field];

    if (definition.rows !== SETTING_ROWS.SCHEMA) return [];

    if (definition.page !== page || definition.section !== section) return [];
    const shown = settingVisible(field, view);
    const revealed = definition.visible !== undefined;

    if (!shown && !(revealed && view.accountDrawn)) return [];
    const control = settingControl(field);
    const stored = view.settings[field];

    return descriptionsFor(field, read).map((entry) => ({
      field,
      entry,
      shown,
      revealed,
      ...(control
        ? {
            control: {
              value: control.value(stored),
              options: control.options(view, control.value(stored)),
              search: control.search,
              switch: control.switch,
            },
          }
        : undefined),
    }));
  });
}

export function settingFromOption<Field extends AppSettingField>(
  field: Field,
  token: string,
  view: SettingsVisibility,
): AppSettingValue<Field> | undefined {
  // SAFETY: The control belongs to the field selected, so its stored type is that field's.
  return settingControl(field)?.stored(token, view) as AppSettingValue<Field> | undefined;
}

export function optionFromSetting<Field extends AppSettingField>(
  field: Field,
  value: AppSettingValue<Field> | undefined,
): string {
  const control = settingControl(field);

  // SAFETY: The value is the field selected's own, which its control reads at the one width every field's shares.
  return control === undefined ? String(value) : control.value(value as StoredSettingValue);
}

interface SettingAnalytics {
  id: AppSettingId;
  value: ProductSettingValue;
}

export function settingAnalytics(
  field: AppSettingField,
  settings: Pick<StoredAppSettings, AppSettingField>,
): SettingAnalytics | undefined {
  const definition = APP_SETTING_SCHEMA[field];
  const id = definition.ids[0];

  if (!definition.analytics || id === undefined) return undefined;

  // SAFETY: The reading belongs to the field selected, whose stored value this is.
  return { id, value: definition.analytics.value(settings[field] as StoredSettingValue) };
}

const appSettingDefaults = Object.fromEntries(
  APP_SETTING_FIELDS.map((field) => [field, APP_SETTING_SCHEMA[field].default]),
);

type AppSettingDefaults = {
  readonly [Field in AppSettingField]: (typeof APP_SETTING_SCHEMA)[Field]["default"];
};

function typedAppSettingDefaults(): AppSettingDefaults {
  // SAFETY: Each field is paired with the default declared by its own schema entry.
  return appSettingDefaults as AppSettingDefaults;
}

export const APP_SETTING_DEFAULTS = typedAppSettingDefaults();

export function settingsScopeChanged(
  settings: Pick<StoredAppSettings, AppSettingField>,
  scope: SettingsResetScope,
  view: SettingsVisibility,
): boolean {
  return APP_SETTING_FIELDS.some((field) => {
    const definition = APP_SETTING_SCHEMA[field];

    if (definition.resetScope !== scope) return false;

    if (!settingVisible(field, view)) return false;

    return settings[field] !== definition.default;
  });
}
