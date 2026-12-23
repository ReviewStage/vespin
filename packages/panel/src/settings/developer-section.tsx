import {
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingsRowsInput,
} from "@repo/settings";
import { DeveloperIcon, SettingsRowMark, SettingsSection } from "@repo/ui";
import { SchemaSettingRows } from "./schema-rows.js";

export function DeveloperSection({ view }: { view: SettingsRowsInput }): React.JSX.Element {
  return (
    <SettingsSection>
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
