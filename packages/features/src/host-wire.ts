import { HOST_INSTALL_PATH } from "./host-release.js";

export {
  type DevicePresenceAnswer,
  GITHUB_TOKEN_REFRESH,
  HOST_PAIRING_POLL_STATUS,
  HOST_USER_CODE,
  HOST_WIRE,
  type Host,
  type HostEnrollAnswer,
  type HostPairingAnswer,
  type HostPairingPollAnswer,
  type HostPairingStartAnswer,
  type HostPairingStartRequest,
  hostConnectPath,
  hostIdRequestSchema,
  hostInstallCommand,
  hostPairingCodeRequestSchema,
  hostPairingHeldDataSchema,
  hostRemovedDataSchema,
  hostUpgradeCommand,
  hostUpgradeNeededDataSchema,
  hostUserCodeOf,
  hostVersionMeets,
  type MacAppIconAnswer,
  type MachineAllowedAppsAnswer,
  macAppIconRequestSchema,
  machineChangeRequestSchema,
  type OwnDeviceEnrollRequest,
  readHostVersion,
  shownHostUserCode,
} from "@repo/wire/hosts";

export const HOST_COMMAND = `~/${HOST_INSTALL_PATH.COMMAND_LINK.join("/")}`;

export const HOST_UNINSTALL_COMMAND = `${HOST_COMMAND} uninstall`;
