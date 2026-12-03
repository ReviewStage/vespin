import { PRODUCT_NAME } from "@repo/features/product-name";
import { MICROPHONE_STATUS, type MicrophoneStatus } from "@repo/settings/microphone";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import {
  type MicrophoneControl,
  NOTIFICATIONS_STATUS,
  type NotificationsControl,
} from "@repo/settings/settings-controls";
import { MicrophoneIcon, NotificationsIcon, SettingsSection } from "@repo/ui";
import { ComputerUsePermissionRows } from "./computer-use-section.js";
import { PERMISSION_STANDING, PermissionRow, type PermissionStanding } from "./permission-row.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

function microphoneStanding(status: MicrophoneStatus): PermissionStanding {
  switch (status) {
    case MICROPHONE_STATUS.GRANTED:
      return PERMISSION_STANDING.ALLOWED;
    case MICROPHONE_STATUS.NOT_DETERMINED:
      return PERMISSION_STANDING.ASK;
    case MICROPHONE_STATUS.DENIED:
      return PERMISSION_STANDING.DENIED;
    default:
      return PERMISSION_STANDING.UNKNOWN;
  }
}

export function PermissionsSection({
  notifications,
  microphone,
  computerUse,
}: {
  notifications: NotificationsControl;
  microphone?: MicrophoneControl | undefined;
  computerUse: boolean;
}): React.JSX.Element {
  const standing = microphone === undefined ? undefined : microphoneStanding(microphone.status);

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.PERMISSIONS)}
      caption={`What macOS lets ${PRODUCT_NAME} do on this Mac. Each is changed in System Settings › Privacy & Security.`}
    >
      {notifications.status === NOTIFICATIONS_STATUS.UNKNOWN ? null : (
        <PermissionRow
          icon={<NotificationsIcon />}
          label="Notifications"
          standing={
            notifications.status === NOTIFICATIONS_STATUS.ON
              ? PERMISSION_STANDING.ALLOWED
              : PERMISSION_STANDING.DENIED
          }
          purpose="To tell you when a command waits on you."
          onOpenSettings={notifications.onOpenSettings}
        />
      )}
      {microphone === undefined || standing === undefined ? null : (
        <PermissionRow
          icon={<MicrophoneIcon />}
          label="Microphone"
          anchor={SETTINGS_SEARCH_ROW.MICROPHONE}
          standing={standing}
          purpose="To hear you when you dictate."
          onAllow={microphone.onRequest}
          onOpenSettings={microphone.onOpenSettings}
        />
      )}
      {computerUse ? <ComputerUsePermissionRows /> : null}
    </SettingsSection>
  );
}
