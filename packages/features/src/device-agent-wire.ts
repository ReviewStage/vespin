import { DEVICE_AGENT_FOLDER } from "./checkout-path.js";

export { DEVICE_ARCH, type DeviceArch } from "@repo/wire";

export {
  DEVICE_KIND,
  DEVICE_LAUNCH_STEP,
  DEVICE_LAUNCH_UNSTARTED,
  DEVICE_PLATFORM,
  DEVICE_SETUP,
  type DeviceLaunchStep,
  type DeviceLaunchUnstarted,
  type DevicePlatform,
} from "@repo/wire/agents";

export {
  DEVICE_AGENT_BOUNDS,
  DEVICE_AGENT_LINE_CAPABILITY,
  DEVICE_AGENT_LINE_KIND,
  DEVICE_AGENT_REQUEST_KIND,
  DEVICE_CAPABILITY,
  DEVICE_LAUNCH_STEPS,
  DEVICE_MODEL_MAX_CHARS,
  DEVICE_VMS_UNAVAILABLE,
  DEVICE_VMS_UNAVAILABLE_WHY,
  type DeviceAgentAnswer,
  type DeviceAgentLaunchPayload,
  type DeviceAgentLaunchSecrets,
  type DeviceAgentLine,
  type DeviceAgentLineKind,
  type DeviceAgentObject,
  type DeviceAgentRelease,
  type DeviceAgentRequest,
  type DeviceAgentRequestKind,
  type DeviceAgentWorkspace,
  type DeviceCapability,
  type DeviceMachine,
  type DeviceSetup,
  type DeviceVmsUnavailable,
  deviceAgentAnswerSchema,
  deviceAgentDiffArgsSchema,
  deviceAgentFetchArgsSchema,
  deviceAgentFilesPayloadSchema,
  deviceAgentLaunchPayloadSchema,
  deviceAgentLaunchSecretsSchema,
  deviceAgentObjectSchema,
  deviceAgentProbeArgsSchema,
  deviceAgentReadArgsSchema,
  deviceAgentRegisterRequestSchema,
  deviceAgentStdinPayloadSchema,
  deviceAgentUploadArgsSchema,
  deviceSetupSchema,
  deviceVmsUnavailableSchema,
  HOST_UPDATE,
  HOST_UPDATE_FAILURE_MAX_CHARS,
  type HostUpdate,
  hostUpdateSchema,
} from "@repo/wire/device-agents";

const DEVICE_AGENT_ROOT = {
  SHARED_FILES: "vespin",
  ATTACHMENTS: "attachments",
} as const;

export interface DeviceAgentLayout {
  readonly folder: string;
  readonly checkoutPath: string;
  readonly attachments: string;
  readonly sharedFiles: string;
}

export interface DeviceAgentRoots {
  readonly agentsFolder: string;
  readonly tempFolder: string;
  readonly attachmentsFolder: string;
}

function under(parent: string, child: string): string {
  let end = parent.length;

  while (end > 1 && parent[end - 1] === "/") end -= 1;

  return [parent.slice(0, end), child].join("/");
}

export function deviceAgentsFolder(home: string): string {
  return under(home, DEVICE_AGENT_FOLDER.ROOT);
}

export function deviceAgentTempFolder(machineTemp: string): string {
  return under(machineTemp, DEVICE_AGENT_ROOT.SHARED_FILES);
}

export function deviceAgentAttachmentsFolder(stateRoot: string): string {
  return under(stateRoot, DEVICE_AGENT_ROOT.ATTACHMENTS);
}

export function deviceAgentRepositoryPath(folder: string, repository: string): string {
  return [folder, repository.toLowerCase()].join("/");
}

export function deviceAgentCheckoutPaths(
  home: string,
  agentId: string,
  repository: string | undefined,
  own: boolean,
): readonly string[] {
  const folder = [deviceAgentsFolder(home), agentId].join("/");

  return [
    ...(repository === undefined ? [] : [deviceAgentRepositoryPath(folder, repository)]),
    ...(own ? [[folder, DEVICE_AGENT_FOLDER.REPOSITORY].join("/")] : []),
  ];
}

export function deviceAgentLayoutIn(roots: DeviceAgentRoots, agentId: string): DeviceAgentLayout {
  const folder = [roots.agentsFolder, agentId].join("/");

  return {
    folder,
    checkoutPath: [folder, DEVICE_AGENT_FOLDER.REPOSITORY].join("/"),
    attachments: [roots.attachmentsFolder, agentId].join("/"),
    sharedFiles: [roots.tempFolder, agentId].join("/"),
  };
}
