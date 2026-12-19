import {
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingsRowsInput,
} from "@repo/settings";
import type { NotificationsControl } from "@repo/settings/settings-controls";
import { SettingsSection } from "@repo/ui";
import { SchemaSettingRows } from "./schema-rows.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SoundsSection } from "./sounds-section.js";

export function PreferencesPage({
  view,
  notifications,
}: {
  view: SettingsRowsInput;
  notifications: NotificationsControl;
}): React.JSX.Element {
  return (
    <>
      <SettingsSection {...settingsSectionHead(SECTION.PREFERENCES_GENERAL)}>
        <SchemaSettingRows
          page={SCHEMA_SETTINGS_PAGE.PREFERENCES}
          section={SETTING_SECTION.GENERAL}
          view={view}
        />
      </SettingsSection>
      <SettingsSection {...settingsSectionHead(SECTION.PREFERENCES_AGENTS)}>
        <SchemaSettingRows
          page={SCHEMA_SETTINGS_PAGE.PREFERENCES}
          section={SETTING_SECTION.AGENTS}
          view={view}
        />
      </SettingsSection>
      <SoundsSection view={view} notifications={notifications} />
    </>
  );
}
