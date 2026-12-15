import {
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingsRowsInput,
} from "@repo/settings";
import { DeveloperMark, SettingsSection } from "@repo/ui";
import { SchemaSettingRows } from "./schema-rows.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

export function DeveloperSection({ view }: { view: SettingsRowsInput }): React.JSX.Element {
  const head = settingsSectionHead(SECTION.ABOUT_DEVELOPER);

  return (
    <SettingsSection
      {...head}
      title={
        <>
          {head.title} <DeveloperMark />
        </>
      }
    >
      <SchemaSettingRows
        page={SCHEMA_SETTINGS_PAGE.ABOUT}
        section={SETTING_SECTION.DEVELOPER}
        view={view}
      />
    </SettingsSection>
  );
}
