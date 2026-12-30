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
  VERSION: "0.36.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "2f549a327a2b59034b2dce62a14f2e36656b68fec7576bbfa1908d18143292aa",
    [HOST_TARGET.LINUX_ARM64]: "e94e3f2e22263c66b38f60b462997379fd5a6a6983d24e3d7472fc312e17cf9a",
    [HOST_TARGET.DARWIN_ARM64]: "ce2d6d9fb193220cd42c3bc3bd58545ef46474e6a6f4a5cefca647981059912f",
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
