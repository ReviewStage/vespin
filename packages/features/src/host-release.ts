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
  VERSION: "0.28.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "6462b09dbc9073053059e843d7b5e542e2ab7c04bb70ac9d6a94b36e1a4172b0",
    [HOST_TARGET.LINUX_ARM64]: "67e1528a8d57779460e3d5931d34d8937b8d04c5bb449dfbb2ae23b9c4fa46f9",
    [HOST_TARGET.DARWIN_ARM64]: "685c684a103807230f47149321432aff1fae32312783a01b8c50f7db2d29a966",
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
