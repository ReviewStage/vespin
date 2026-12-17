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
  VERSION: "0.11.0",
  SHA256: {
    [HOST_TARGET.LINUX_X64]: "27e3e0f7d7f7aa7f34212c08a12d26cd6251290c267768868887e340bd7f20ba",
    [HOST_TARGET.LINUX_ARM64]: "b6409caee50c4babefb2b2ec92c727474fc72bcce174e0e900903c2850f108f9",
    [HOST_TARGET.DARWIN_ARM64]: "f78dbd70ecf8afc2dd2792f66b7590d87358b5192762f1e7a595d0aab4de1e89",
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
