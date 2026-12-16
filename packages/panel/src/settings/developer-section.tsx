import {
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingsRowsInput,
} from "@repo/settings";
import { DeveloperIcon, SettingsRowMark, SettingsSection } from "@repo/ui";
import { SchemaSettingRows } from "./schema-rows.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

export function DeveloperSection({ view }: { view: SettingsRowsInput }): React.JSX.Element {
  return (
    <SettingsSection {...settingsSectionHead(SECTION.ABOUT_DEVELOPER)}>
      <SchemaSettingRows
        page={SCHEMA_SETTINGS_PAGE.ABOUT}
        section={SETTING_SECTION.DEVELOPER}
        view={view}
        leadings={() => (
          <SettingsRowMark>
            <DeveloperIcon />
          </SettingsRowMark>
        )}
      />
    </SettingsSection>
  );
}
