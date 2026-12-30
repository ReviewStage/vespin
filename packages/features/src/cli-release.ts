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
  VERSION: "0.19.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "07e0e9bfe2e97580c8d7599b856011ed3e78d90460d7ca994d89a79626aae389",
    [HOST_TARGET.LINUX_ARM64]: "41e3917b10cff55903388f7c8450d376f6528973acfa79a8220301ca6c7f255f",
    [HOST_TARGET.DARWIN_ARM64]: "5fb07882e1e9ec7b2b7163d121fbe009e7e5353d54cca11129c3cf626649c54d",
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
