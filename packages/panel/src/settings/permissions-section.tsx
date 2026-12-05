import { PRODUCT_NAME } from "@repo/features/product-name";
import { ACT_KIND } from "@repo/host/acts";
import { MAC_PERMISSION } from "@repo/settings/mac-permissions";
import { MICROPHONE_STATUS, type MicrophoneStatus } from "@repo/settings/microphone";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import { type MicrophoneControl, NOTIFICATIONS_STATUS } from "@repo/settings/settings-controls";
import {
  MicrophoneIcon,
  NotificationsIcon,
  PERMISSION_STANDING,
  PermissionMark,
  PermissionRow,
  type PermissionStanding,
  SettingsSection,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { pressMutation } from "../act-mutations.js";
import { appStateQuery, selectNotifications } from "../use-app-state.js";
import { ComputerUsePermissionRows } from "./computer-use-section.js";
import { usePermissionArt } from "./permission-art.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

function microphoneStanding(status: MicrophoneStatus): PermissionStanding {
  switch (status) {
    case MICROPHONE_STATUS.GRANTED:
      return PERMISSION_STANDING.ALLOWED;
    case MICROPHONE_STATUS.NOT_DETERMINED:
    case MICROPHONE_STATUS.DENIED:
      return PERMISSION_STANDING.ASK;
    default:
      return PERMISSION_STANDING.UNKNOWN;
  }
}

function NotificationsRow(): React.JSX.Element {
  const art = usePermissionArt();
  const status = useQuery({ ...appStateQuery, select: selectNotifications }).data?.status;
  const { mutate: askNotifications } = useMutation(pressMutation(ACT_KIND.NOTIFICATIONS_REQUEST));

  const { mutate: openNotificationSettings } = useMutation(
    pressMutation(ACT_KIND.NOTIFICATIONS_OPEN_SETTINGS),
  );

  return (
    <PermissionRow
      mark={
        <PermissionMark
          glyph={<NotificationsIcon />}
          symbol={art.symbolOf(MAC_PERMISSION.NOTIFICATIONS)}
        />
      }
      label="Notifications"
      standing={
        status === NOTIFICATIONS_STATUS.ON ? PERMISSION_STANDING.ALLOWED : PERMISSION_STANDING.ASK
      }
      purpose="To tell you when an agent finishes or a command waits on you."
      onGrant={
        status === NOTIFICATIONS_STATUS.OFF
          ? () => openNotificationSettings()
          : () => askNotifications()
      }
      onOpenSettings={() => openNotificationSettings()}
    />
  );
}

function MicrophoneRow({ microphone }: { microphone: MicrophoneControl }): React.JSX.Element {
  const art = usePermissionArt();

  return (
    <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.MICROPHONE)}>
      <PermissionRow
        mark={
          <PermissionMark
            glyph={<MicrophoneIcon />}
            symbol={art.symbolOf(MAC_PERMISSION.MICROPHONE)}
          />
        }
        label="Microphone"
        standing={microphoneStanding(microphone.status)}
        purpose="To hear you when you dictate."
        onGrant={
          microphone.status === MICROPHONE_STATUS.NOT_DETERMINED
            ? microphone.onRequest
            : microphone.onOpenSettings
        }
        onOpenSettings={microphone.onOpenSettings}
      />
    </div>
  );
}

export function SystemPermissionRows(): React.JSX.Element {
  return (
    <>
      <NotificationsRow />
      <ComputerUsePermissionRows />
    </>
  );
}

export function PermissionsSection({
  microphone,
}: {
  microphone?: MicrophoneControl | undefined;
}): React.JSX.Element {
  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.PERMISSIONS)}
      caption={`What macOS lets ${PRODUCT_NAME} do on this Mac. Each is changed in System Settings › Privacy & Security.`}
    >
      <SystemPermissionRows />
      {microphone === undefined ? null : <MicrophoneRow microphone={microphone} />}
    </SettingsSection>
  );
}
