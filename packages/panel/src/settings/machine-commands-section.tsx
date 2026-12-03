import {
  EXPERIMENT,
  experimentOn,
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingsRowsInput,
  settingRowsForPage,
} from "@repo/settings";
import type { MicrophoneControl, NotificationsControl } from "@repo/settings/settings-controls";
import { SettingsSection } from "@repo/ui";
import { PermissionsSection } from "./permissions-section.js";
import { SchemaSettingRows } from "./schema-rows.js";

export function MachineCommandsSection({
  view,
  notifications,
  microphone,
}: {
  view: SettingsRowsInput;
  notifications: NotificationsControl;
  microphone?: MicrophoneControl | undefined;
}): React.JSX.Element {
  const computerUse = experimentOn(view.settings.experiments, EXPERIMENT.COMPUTER_USE);

  const own =
    settingRowsForPage(SCHEMA_SETTINGS_PAGE.THIS_MAC, SETTING_SECTION.MAIN, view).length > 0;

  return (
    <>
      {own ? (
        <SettingsSection>
          <SchemaSettingRows page={SCHEMA_SETTINGS_PAGE.THIS_MAC} view={view} />
        </SettingsSection>
      ) : null}
      <PermissionsSection
        notifications={notifications}
        microphone={microphone}
        computerUse={computerUse}
      />
    </>
  );
}
