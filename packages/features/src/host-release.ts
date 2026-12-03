export const RELEASE_REPOSITORY = "ReviewStage/vespin";

/** Where the host installs itself under an account's home, as path segments. */
export const HOST_INSTALL_PATH = {
  COMMAND_LINK: [".local", "bin", "vespin-host"],
  RELEASES: [".local", "share", "vespin-host"],
  STATE: [".local", "state", "vespin-host"],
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
  VERSION: "0.17.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "b6a9b7fa33156a4c8957cd02514ad30b38dab22829210938e267dc6ed03e9a2a",
    [HOST_TARGET.LINUX_ARM64]: "b5e634ffaf1be253a4b5a32babf4b50af8f8aac7ed3d95e4f81156e369f6cb98",
    [HOST_TARGET.DARWIN_ARM64]: "961f8f4ec9e9eb26c30fd3065176d382878c4be4f241009e6d49904ae1a37533",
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
