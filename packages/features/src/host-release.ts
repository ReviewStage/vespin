export const RELEASE_REPOSITORY = "ReviewStage/vespin";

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
  VERSION: "0.22.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "f28761e5a26a018c57246c80cb798b0e98d02a64781434774884307656b4c2ad",
    [HOST_TARGET.LINUX_ARM64]: "5ccdeab18e4e5024ba69af600739017d584025cfeb4a4bd9ac0dad6f12178ea4",
    [HOST_TARGET.DARWIN_ARM64]: "c0daf66ced38c1f0194b5ae0692a946a38a7fb8c3166a4ff86856a0ada4d02a3",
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
