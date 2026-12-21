export const RELEASE_REPOSITORY = "ReviewStage/vespin";

export const HOST_INSTALL_PATH = {
  COMMAND_LINK: [".local", "bin", "vespin-host"],
  RELEASES: [".local", "share", "vespin-host"],
  STATE: [".local", "state", "vespin-host"],
} as const;

export const HOST_SMOLVM = {
  FOLDER: "smolvm",
  BINARY: "smolvm-bin",
  LIB: "lib",
  AGENT_ROOTFS: "agent-rootfs.tar",
} as const;

export const HOST_TARGET = {
  LINUX_X64: "linux-x64",
  LINUX_ARM64: "linux-arm64",
  DARWIN_ARM64: "darwin-arm64",
} as const;

export type HostTarget = (typeof HOST_TARGET)[keyof typeof HOST_TARGET];

export interface HostRelease {
  readonly VERSION: string;
  readonly SHA256: {
    readonly [HOST_TARGET.LINUX_X64]: string;
    readonly [HOST_TARGET.LINUX_ARM64]: string;
    readonly [HOST_TARGET.DARWIN_ARM64]?: string;
  };
}

export const HOST_RELEASE: HostRelease | undefined = {
  VERSION: "0.30.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "214704190fa5cdc7bbe6c5ff50f142164c51da2e252115ff8bbcdb6b7004b03c",
    [HOST_TARGET.LINUX_ARM64]: "b3ad0e12d8f8fb52544105971d99b6b76b342c14053be4a337c47f50fd03602d",
    [HOST_TARGET.DARWIN_ARM64]: "a7e3cbca526a220ab9165189454326b07efebe759435af6c71019f672b037d6e",
  },
};

function hostReleaseTag(version: string): string {
  return `host-v${version}`;
}

export function hostTarballName(version: string, target: HostTarget): string {
  return `vespin-host-${version}-${target}.tar.gz`;
}

export function hostTarballUrl(version: string, target: HostTarget): string {
  return `https://github.com/${RELEASE_REPOSITORY}/releases/download/${hostReleaseTag(version)}/${hostTarballName(version, target)}`;
}
