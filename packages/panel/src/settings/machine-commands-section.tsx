import {
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingsRowsInput,
  settingRowsForPage,
} from "@repo/settings";
import type { MicrophoneControl } from "@repo/settings/settings-controls";
import { SettingsSection } from "@repo/ui";
import { PermissionsSection } from "./permissions-section.js";
import { SchemaSettingRows } from "./schema-rows.js";
import { VmFilesSection } from "./vm-files-section.js";

export function MachineCommandsSection({
  view,
  microphone,
}: {
  view: SettingsRowsInput;
  microphone?: MicrophoneControl | undefined;
}): React.JSX.Element {
  const own =
    settingRowsForPage(SCHEMA_SETTINGS_PAGE.THIS_MAC, SETTING_SECTION.MAIN, view).length > 0;

  return (
    <>
      {own ? (
        <SettingsSection>
          <SchemaSettingRows page={SCHEMA_SETTINGS_PAGE.THIS_MAC} view={view} />
        </SettingsSection>
      ) : null}
      <VmFilesSection />
      <PermissionsSection microphone={microphone} />
    </>
  );
}
