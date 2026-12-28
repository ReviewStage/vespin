import { loadingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppSettingField,
  type SettingSection,
  type SettingsPage,
  type SettingsRowsInput,
  settingFromOption,
  settingRowsDrawnForPage,
} from "@repo/settings";
import {
  footerToneOf,
  type Glyph,
  ListSection,
  LoadingRow,
  MenuPickRow,
  rejectionWords,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  ToggleRow,
} from "@repo/ui-native";
import { actionRefused, type WireValue } from "@repo/wire";
import { APP_SETTING_KIND, APP_TOGGLE_VALUE } from "@repo/wire/app-settings";
import { Fragment, type ReactNode, useState } from "react";
import { useHostActs } from "./host/host-provider.js";
import { useSettingsRowsInput } from "./settings-rows-input.js";
import { useLatestWrites } from "./use-write.js";

const NO_ROUNDS: ReadonlyMap<AppSettingField, number> = new Map();

type SchemaRow = ReturnType<typeof settingRowsDrawnForPage>[number];

export const SCHEMA_SECTION_LOOK = {
  GROUPED: "grouped",
  ROW_EACH: "row-each",
} as const;

type SchemaSectionLook = (typeof SCHEMA_SECTION_LOOK)[keyof typeof SCHEMA_SECTION_LOOK];

export interface SchemaScreenSection {
  readonly page: SettingsPage;
  readonly section: SettingSection;
  readonly title: string | undefined;
  readonly fields: readonly AppSettingField[];
  readonly look: SchemaSectionLook;
  readonly symbol?: Glyph | undefined;
}

function rowsOf(section: SchemaScreenSection, view: SettingsRowsInput): readonly SchemaRow[] {
  return settingRowsDrawnForPage(section.page, section.section, view).filter((row) =>
    section.fields.includes(row.field),
  );
}

export function SchemaSettingsScreen({
  sections,
  top,
  children,
}: {
  sections: readonly SchemaScreenSection[];
  top?: ReactNode;
  children?: ReactNode;
}): React.JSX.Element {
  const acts = useHostActs();
  const view = useSettingsRowsInput();
  const setting = useLatestWrites<string, string>(rejectionWords);
  const [rounds, setRounds] = useState<ReadonlyMap<AppSettingField, number>>(NO_ROUNDS);

  if (view === undefined) {
    return (
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          <ListSection>
            <LoadingRow words={loadingWords("your settings")} />
          </ListSection>
        </SettingsForm>
      </Screen>
    );
  }

  const store = (field: AppSettingField, token: string, value: WireValue | undefined) => {
    void setting
      .run(field, token, () => acts[ACT_KIND.SETTING_UPDATE]({ field, value }).then(actionRefused))
      .then((landed) => {
        if (!landed) setRounds((was) => new Map(was).set(field, (was.get(field) ?? 0) + 1));
      });
  };

  const refusalOf = (rows: readonly SchemaRow[]) =>
    rows.flatMap((row) => setting.refusals.get(row.field) ?? []).join(" ") || undefined;

  const toggle = ({ field, entry }: SchemaRow, symbol: Glyph | undefined) => (
    <ToggleRow
      key={rounds.get(field) ?? 0}
      label={entry.label}
      symbol={symbol}
      testId={`setting-${field}`}
      on={entry.value === APP_TOGGLE_VALUE.ON}
      onChange={(on) => store(field, String(on), on)}
    />
  );

  const pick = ({ field, entry, control: drawn }: SchemaRow) =>
    drawn === undefined ? null : (
      <MenuPickRow
        key={rounds.get(field) ?? 0}
        label={entry.label}
        options={drawn.options.map((option) => ({ id: option.value, label: option.label }))}
        picked={drawn.value}
        onPick={(token) => {
          if (token !== setting.newest(field, drawn.value)) {
            store(field, token, settingFromOption(field, token, view));
          }
        }}
      />
    );

  const control = (row: SchemaRow, symbol: Glyph | undefined) => (
    <Fragment key={row.entry.id}>
      {row.entry.kind === APP_SETTING_KIND.TOGGLE ? toggle(row, symbol) : pick(row)}
    </Fragment>
  );

  const grouped = (section: SchemaScreenSection, rows: readonly SchemaRow[]) => {
    const refusal = refusalOf(rows);

    return rows.length === 0 ? null : (
      <ListSection
        key={section.section}
        title={section.title}
        footer={refusal}
        footerTone={footerToneOf(refusal)}
      >
        {rows.map((row) => control(row, section.symbol))}
      </ListSection>
    );
  };

  const rowEach = (section: SchemaScreenSection, rows: readonly SchemaRow[]) =>
    rows.map((row, index) => (
      <ListSection
        key={row.entry.id}
        title={index === 0 ? section.title : undefined}
        footer={refusalOf([row]) ?? row.entry.detail}
        footerTone={footerToneOf(refusalOf([row]))}
      >
        {control(row, section.symbol)}
      </ListSection>
    ));

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      <SettingsForm privateContent>
        {top}
        {sections.map((section) =>
          section.look === SCHEMA_SECTION_LOOK.GROUPED
            ? grouped(section, rowsOf(section, view))
            : rowEach(section, rowsOf(section, view)),
        )}
        {children}
      </SettingsForm>
    </Screen>
  );
}
