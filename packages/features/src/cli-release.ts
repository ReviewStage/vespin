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
  VERSION: "0.17.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "056a044391351fd9c63bdb21f819df9ca2cf90d4424da693e64aaeed73f71325",
    [HOST_TARGET.LINUX_ARM64]: "d22ca08b8c7590d055b374e9f174c4c0e469b3ddff26e9605bb2f19b1e30b0ce",
    [HOST_TARGET.DARWIN_ARM64]: "b10e6493233c3c2d04ab919e0be01fba5a4a9e120bd3e2f39f9138241561de71",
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
