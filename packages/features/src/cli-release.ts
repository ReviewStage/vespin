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
  VERSION: "0.6.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "01ad3a84c23b485eeb477eaf8a512c530e015cdb64889b5543b987824e57ac3d",
    [HOST_TARGET.LINUX_ARM64]: "51fffed7185803325321793398528d93cca8ddec13309ffd7aa0c294b91b4b30",
    [HOST_TARGET.DARWIN_ARM64]: "f8f2a88691d02611b8049d5a86f6d3ea9f527a94525d370c066ef8aa8c0c71b9",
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
