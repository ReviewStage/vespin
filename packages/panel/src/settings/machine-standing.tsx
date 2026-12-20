import { DEVICE_STANDING } from "@repo/features/agent-wire";
import type { DevicePlatform } from "@repo/features/device-agent-wire";
import { DEVICE_PLATFORM_NAME, devicePlatformOf } from "@repo/features/device-platform";
import { type HostStanding, MACHINE_STANDING_WORDS } from "@repo/features/machines-settings-words";
import { SETTINGS_ROW_STATE, SettingsFacts, SettingsRowMark, SettingsRowStateLine } from "@repo/ui";
import { DeviceGlyph, DeviceStandingGlyph } from "../tasks/runs-on.js";

const STANDING_SAID = {
  [DEVICE_STANDING.SETTING_UP]: SETTINGS_ROW_STATE.PLAIN,
  [DEVICE_STANDING.SETUP_INTERRUPTED]: SETTINGS_ROW_STATE.ATTENTION,
  [DEVICE_STANDING.FAILED]: SETTINGS_ROW_STATE.ATTENTION,
} as const;

export function MachineMark({
  platform,
  standing,
}: {
  platform: DevicePlatform | undefined;
  standing?: HostStanding | undefined;
}): React.JSX.Element {
  const device = { platform: devicePlatformOf({ platform }) };

  return (
    <SettingsRowMark>
      {standing === undefined ? (
        <DeviceGlyph device={device} />
      ) : (
        <DeviceStandingGlyph device={device} standing={standing} />
      )}
    </SettingsRowMark>
  );
}

export function MachineStandingLine({
  standing,
  platform,
}: {
  standing: HostStanding | undefined;
  platform: DevicePlatform | undefined;
}): React.JSX.Element {
  const said =
    standing === DEVICE_STANDING.SETTING_UP ||
    standing === DEVICE_STANDING.SETUP_INTERRUPTED ||
    standing === DEVICE_STANDING.FAILED;

  return (
    <SettingsFacts>
      {said ? (
        <SettingsRowStateLine state={STANDING_SAID[standing]}>
          {MACHINE_STANDING_WORDS[standing]}
        </SettingsRowStateLine>
      ) : null}
      <span>{DEVICE_PLATFORM_NAME[devicePlatformOf({ platform })]}</span>
    </SettingsFacts>
  );
}
