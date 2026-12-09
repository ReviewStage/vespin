import { signedInAccountId } from "@repo/credentials/snapshot";
import { loadingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount, selectAppSettingsView } from "@repo/host/app-state-reads";
import {
  AGENT_ENTER,
  AGENT_ENTER_TOUCH_DETAIL,
  APP_SETTING_ID,
  type AppSettingField,
  isAgentEnter,
  SETTING_SECTION,
  SETTINGS_PAGE,
  type SettingsRowsInput,
  settingFromOption,
  settingRowsDrawnForPage,
} from "@repo/settings";
import { PREFERENCES_SECTION_HEAD, TOUCH_PREFERENCE_FIELDS } from "@repo/settings/settings-views";
import {
  footerToneOf,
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
import { useQuery } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useLatestWrites } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const NO_ROUNDS: ReadonlyMap<AppSettingField, number> = new Map();

type SchemaRow = ReturnType<typeof settingRowsDrawnForPage>[number];

type PreferencesSection = keyof typeof TOUCH_PREFERENCE_FIELDS;

const selectCapabilities = (state: AppStateSnapshot) => state.run.capabilities;

function detailOf({ entry, control }: SchemaRow): string | undefined {
  return entry.id !== APP_SETTING_ID.AGENT_ENTER || control === undefined
    ? entry.detail
    : AGENT_ENTER_TOUCH_DETAIL[isAgentEnter(control.value) ? control.value : AGENT_ENTER.STEER];
}

function rowsOf(section: PreferencesSection, view: SettingsRowsInput): readonly SchemaRow[] {
  const fields: readonly AppSettingField[] = TOUCH_PREFERENCE_FIELDS[section];

  return settingRowsDrawnForPage(SETTINGS_PAGE.PREFERENCES, section, view).filter((row) =>
    fields.includes(row.field),
  );
}

export default function PreferencesScreen() {
  const acts = useHostActs();
  const { data: settings } = useQuery({ ...appStateQuery, select: selectAppSettingsView });
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const { data: capabilities = [] } = useQuery({ ...appStateQuery, select: selectCapabilities });
  const setting = useLatestWrites<string, string>(rejectionWords);
  const [rounds, setRounds] = useState<ReadonlyMap<AppSettingField, number>>(NO_ROUNDS);

  if (settings === undefined) {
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

  const view: SettingsRowsInput = {
    settings,
    accountDrawn: account !== undefined && signedInAccountId(account) !== undefined,
    capabilities,
  };

  const store = (field: AppSettingField, token: string, value: WireValue | undefined) => {
    void setting
      .run(field, token, () => acts[ACT_KIND.SETTING_UPDATE]({ field, value }).then(actionRefused))
      .then((landed) => {
        if (!landed) setRounds((was) => new Map(was).set(field, (was.get(field) ?? 0) + 1));
      });
  };

  const refusalOf = (rows: readonly SchemaRow[]) =>
    rows.flatMap((row) => setting.refusals.get(row.field) ?? []).join(" ") || undefined;

  const toggle = ({ field, entry }: SchemaRow) => (
    <ToggleRow
      key={rounds.get(field) ?? 0}
      label={entry.label}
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

  const control = (row: SchemaRow) => (
    <Fragment key={row.entry.id}>
      {row.entry.kind === APP_SETTING_KIND.TOGGLE ? toggle(row) : pick(row)}
    </Fragment>
  );

  const general = rowsOf(SETTING_SECTION.GENERAL, view);
  const agents = rowsOf(SETTING_SECTION.AGENTS, view);
  const generalRefusal = refusalOf(general);

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      <SettingsForm>
        {general.length === 0 ? null : (
          <ListSection
            title={PREFERENCES_SECTION_HEAD[SETTING_SECTION.GENERAL]}
            footer={generalRefusal}
            footerTone={footerToneOf(generalRefusal)}
          >
            {general.map(control)}
          </ListSection>
        )}
        {agents.map((row, index) => (
          <ListSection
            key={row.entry.id}
            title={index === 0 ? PREFERENCES_SECTION_HEAD[SETTING_SECTION.AGENTS] : undefined}
            footer={refusalOf([row]) ?? detailOf(row)}
            footerTone={footerToneOf(refusalOf([row]))}
          >
            {control(row)}
          </ListSection>
        ))}
      </SettingsForm>
    </Screen>
  );
}
