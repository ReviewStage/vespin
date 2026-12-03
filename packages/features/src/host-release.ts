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
  VERSION: "0.19.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "99c0ec0f6c5610cf724f039c165501849009999d0a94f6b7e53d5698ee711acc",
    [HOST_TARGET.LINUX_ARM64]: "886893e44458c5dbdc1538ae26230721885c12b3b4044ccf488deead057369b9",
    [HOST_TARGET.DARWIN_ARM64]: "e1303e606f636a2bd0684e937e48b2934b334a68ea88ad632965d08373db0e8f",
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
