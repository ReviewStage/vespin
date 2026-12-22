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
  VERSION: "0.31.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "70d7c9519d6c4809abdd8bc05fd62a0fa753c498d369e0c28c6bddb5cff75825",
    [HOST_TARGET.LINUX_ARM64]: "2a5097128ddf5ef0b36183ff541672914eb74f29edcb7eb9454eae520512e065",
    [HOST_TARGET.DARWIN_ARM64]: "21fdcb2fdfb125a6e58b0dbcabbfca63974ca4e684c4968a6b9967f9260a7079",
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
