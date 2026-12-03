import { HOST_TARGET, type HostTarget, RELEASE_REPOSITORY } from "./host-release.js";

const CLI_PACKAGE = "vespin";

export const CLI_INSTALL_MODE = "cli";

const LINK_FOLDER = [".local", "bin"] as const;

export const CLI_LINK_FOLDER = `~/${LINK_FOLDER.join("/")}`;

/** Where the curl-installed CLI keeps its releases and its command link under an account's home, as path segments. */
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
  VERSION: "0.7.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "d0f59e6bd0c89a05e63f435c9a3576c4fcb8672f720bbacb64c58a67e7ef9988",
    [HOST_TARGET.LINUX_ARM64]: "6e33b168646bbe7c5a12a01786c4a449a8e5901387a22a1ec773c563ffda287a",
    [HOST_TARGET.DARWIN_ARM64]: "da92c570c6c83c126896c8c0ab8dcaa41c37753c9674da58a9c33c959fc3622e",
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
