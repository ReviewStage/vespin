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
  VERSION: "0.23.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "61e3af5866e519bc076b04d9d468b1a1a63ec1f3396112eda1d2fd4edfaa522d",
    [HOST_TARGET.LINUX_ARM64]: "55773984a2a2e30a10af96ed836796c2b8107627ae0c494ed1ef869155ce2488",
    [HOST_TARGET.DARWIN_ARM64]: "0db9d7edb733d7d36445178baaac90610c24b37a2f776cdc87478c82dfd8c116",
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
