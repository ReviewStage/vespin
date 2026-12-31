import {
  type AppSettingField,
  type DrawnSchemaSettingRow,
  isAppSettingId,
  optionFromSetting,
  type SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingSection,
  type SettingSwitch,
  type SettingsRowsInput,
  settingFromOption,
  settingRowsDrawnForPage,
  type settingRowsForPage,
} from "@repo/settings";
import { type ChipWidth, type FootRow, Reveal, type RowActions } from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { APP_SETTING_KIND, APP_TOGGLE_VALUE } from "@repo/wire/app-settings";
import { useSettingRowWrite } from "./row-write.js";
import { SelectRow } from "./select-row.js";
import { SwitchRow } from "./switch-row.js";

interface OwnOptions {
  readonly token: string;
  readonly options: readonly {
    readonly value: string;
    readonly label: string;
    readonly actions?: RowActions | undefined;
  }[];
  readonly chosen: string | undefined;
  readonly standing: boolean;
  readonly pick: (value: string) => void;
  readonly letGo: () => void;
}

export interface ChoiceMenu {
  readonly section?: ((token: string) => string | undefined) | undefined;
  readonly own?: OwnOptions | undefined;
  readonly foot?: readonly FootRow[] | undefined;
  readonly error?: ShownError | undefined;
}

type SettingOption = NonNullable<
  ReturnType<typeof settingRowsForPage>[number]["control"]
>["options"][number];

function SchemaToggleRow({
  id,
  field,
  label,
  mark,
  leading,
  detail,
  checked,
  onTurned,
}: {
  id: string;
  field: AppSettingField;
  label: string;
  mark: React.ReactNode;
  leading: React.ReactNode;
  detail: string | undefined;
  checked: boolean;
  onTurned: ((enabled: boolean) => void) | undefined;
}): React.JSX.Element {
  const stored = useSettingRowWrite(
    field,
    (enabled: boolean) => enabled,
    (value) => value === true,
  );

  const write =
    onTurned === undefined
      ? stored
      : {
          ...stored,
          run: (enabled: boolean) => {
            onTurned(enabled);
            stored.run(enabled);
          },
        };

  return (
    <SwitchRow
      {...(isAppSettingId(id) ? { anchor: id } : undefined)}
      label={label}
      mark={mark}
      leading={leading}
      detail={detail}
      checked={checked}
      write={write}
    />
  );
}

function SchemaChoiceSwitchRow({
  id,
  field,
  view,
  label,
  detail,
  value,
  turns,
}: {
  id: string;
  field: AppSettingField;
  view: SettingsRowsInput;
  label: string;
  detail: string | undefined;
  value: string;
  turns: SettingSwitch;
}): React.JSX.Element {
  const write = useSettingRowWrite(
    field,
    (enabled: boolean) => settingFromOption(field, enabled ? turns.on : turns.off, view),
    (stored) => optionFromSetting(field, stored) !== turns.off,
  );

  return (
    <SwitchRow
      {...(isAppSettingId(id) ? { anchor: id } : undefined)}
      label={label}
      detail={detail}
      checked={value !== turns.off}
      write={write}
    />
  );
}

function SchemaChoiceRow({
  id,
  field,
  view,
  label,
  detail,
  value,
  options,
  search,
  width,
  faces,
  icons,
  action,
  menu,
}: {
  id: string;
  field: AppSettingField;
  view: SettingsRowsInput;
  label: string;
  detail: string | undefined;
  value: string;
  options: readonly SettingOption[];
  width: ChipWidth | undefined;
  faces: ((token: string) => React.ReactNode) | undefined;
  icons: ((token: string) => React.ReactNode) | undefined;
  search: string | undefined;
  action: React.ReactNode;
  menu: ChoiceMenu | undefined;
}): React.JSX.Element {
  const write = useSettingRowWrite(
    field,
    (token: string) => settingFromOption(field, token, view),
    (value) => optionFromSetting(field, value),
  );

  const own = menu?.own;

  const shown =
    own !== undefined && (value === own.token || own.standing) && own.chosen !== undefined
      ? own.chosen
      : value;

  const listed = [
    ...(own?.options.map((option) => ({
      ...option,
      section: menu?.section?.(own.token),
      masked: true,
    })) ?? []),
    ...options
      .filter((option) => option.value !== own?.token || shown === own.token)
      .map((option) => ({
        ...option,
        ...(faces === undefined ? undefined : { faces: faces(option.value) }),
        ...(icons === undefined ? undefined : { icon: icons(option.value) }),
        section: menu?.section?.(option.value) ?? option.group,
      })),
  ];

  const picked =
    own === undefined
      ? write
      : {
          ...write,
          run: (token: string) => {
            own.letGo();
            write.run(token);
          },
        };

  return (
    <SelectRow
      label={label}
      detail={detail}
      value={shown}
      options={listed}
      parse={(token) =>
        token !== shown && options.some((option) => option.value === token) ? token : undefined
      }
      pickOther={(token) => {
        if (own === undefined || token === shown) return false;

        if (!own.options.some((option) => option.value === token)) return false;
        own.pick(token);

        return true;
      }}
      placeholder={search}
      width={width}
      {...(isAppSettingId(id) ? { anchor: id } : undefined)}
      action={action}
      foot={menu?.foot}
      error={menu?.error}
      write={picked}
    />
  );
}

export function SchemaSettingRows({
  page,
  section = SETTING_SECTION.MAIN,
  view,
  widths,
  faces,
  icons,
  marks,
  leadings,
  actions,
  menus,
  onTurned,
}: {
  page: (typeof SCHEMA_SETTINGS_PAGE)[keyof typeof SCHEMA_SETTINGS_PAGE];
  section?: SettingSection;
  view: SettingsRowsInput;
  widths?: ((field: AppSettingField) => ChipWidth | undefined) | undefined;
  faces?: ((field: AppSettingField, token: string) => React.ReactNode) | undefined;
  icons?: ((field: AppSettingField, token: string) => React.ReactNode) | undefined;
  marks?: ((field: AppSettingField) => React.ReactNode) | undefined;
  leadings?: ((field: AppSettingField) => React.ReactNode) | undefined;
  actions?: ((field: AppSettingField) => React.ReactNode) | undefined;
  menus?: ((field: AppSettingField) => ChoiceMenu | undefined) | undefined;
  onTurned?: ((field: AppSettingField, enabled: boolean) => void) | undefined;
}): React.JSX.Element {
  const rowOf = (row: DrawnSchemaSettingRow): React.ReactNode => {
    const { field, entry, control } = row;

    if (entry.kind === APP_SETTING_KIND.TOGGLE) {
      return (
        <SchemaToggleRow
          key={entry.id}
          id={entry.id}
          field={field}
          label={entry.label}
          mark={marks?.(field)}
          leading={leadings?.(field)}
          detail={entry.detail}
          checked={entry.value === APP_TOGGLE_VALUE.ON}
          onTurned={onTurned === undefined ? undefined : (enabled) => onTurned(field, enabled)}
        />
      );
    }

    if (entry.kind !== APP_SETTING_KIND.CHOICE || !control) return null;

    if (control.switch !== undefined) {
      return (
        <SchemaChoiceSwitchRow
          key={entry.id}
          id={entry.id}
          field={field}
          view={view}
          label={entry.label}
          detail={entry.detail}
          value={control.value}
          turns={control.switch}
        />
      );
    }

    return (
      <SchemaChoiceRow
        key={entry.id}
        id={entry.id}
        field={field}
        view={view}
        label={entry.label}
        detail={entry.detail}
        value={control.value}
        options={control.options}
        search={control.search}
        width={widths?.(field)}
        faces={faces === undefined ? undefined : (token) => faces(field, token)}
        icons={icons === undefined ? undefined : (token) => icons(field, token)}
        action={actions?.(field)}
        menu={menus?.(field)}
      />
    );
  };

  const rows = settingRowsDrawnForPage(page, section, view).map((row) =>
    row.revealed ? (
      <Reveal key={row.entry.id} shown={row.shown}>
        {rowOf(row)}
      </Reveal>
    ) : (
      rowOf(row)
    ),
  );

  return <>{rows}</>;
}
