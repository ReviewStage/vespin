import { HOST_TARGET, type HostTarget, RELEASE_REPOSITORY } from "./host-release.js";

const CLI_PACKAGE = "vespin";

export const CLI_INSTALL_MODE = "cli";

const LINK_FOLDER = [".local", "bin"] as const;

export const CLI_LINK_FOLDER = `~/${LINK_FOLDER.join("/")}`;

export const CLI_INSTALL_PATH = {
  RELEASES: [".local", "share", "vespin-cli", "versions"],
  LINK: [...LINK_FOLDER, "vespin"],
} as const;

export const CLI_COMMAND = {
  NPM_INSTALL: `npm i -g ${CLI_PACKAGE}`,
  LOGIN: `${CLI_PACKAGE} login`,
} as const;

export interface CliRelease {
  readonly VERSION: string;
  readonly SHA256: { readonly [target in HostTarget]: string };
}

export const CLI_RELEASE: CliRelease | undefined = {
  VERSION: "0.21.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "68f64094d1cfccb0ea35428c0a2042135990cab0407c0f3a43951e2e2916f6a7",
    [HOST_TARGET.LINUX_ARM64]: "2e3be8d73f46189ce07e00ce79b2d8c7789d8fef7cee083caa16493353ecb0c0",
    [HOST_TARGET.DARWIN_ARM64]: "205cd4817c89bea7b2d8a953d1ecfa822b46c3d7a89fa76eb8d9a4835022d07b",
  },
};

function cliReleaseTag(version: string): string {
  return `cli-v${version}`;
}

export function cliTarballName(version: string, target: HostTarget): string {
  return `vespin-${version}-${target}.tar.gz`;
}

export function cliTarballUrl(version: string, target: HostTarget): string {
  return `https://github.com/${RELEASE_REPOSITORY}/releases/download/${cliReleaseTag(version)}/${cliTarballName(version, target)}`;
}
