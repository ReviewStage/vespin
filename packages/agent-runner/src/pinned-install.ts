import type { PinnedBuild } from "./pins.js";

const ARCHITECTURES = [
  { arch: "x64", machine: "x86_64" },
  { arch: "arm64", machine: "aarch64" },
] as const;

export interface PinnedInstall {
  readonly name: string;
  readonly folder: string;
  readonly binary: string;
  readonly link: string;
  readonly builds: { readonly x64: PinnedBuild; readonly arm64: PinnedBuild };
  readonly unpack: readonly string[];
  readonly unpacked: string;
}

export function quoted(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

export function pinnedInstallScript(install: PinnedInstall): string {
  const { name } = install;

  const builds = ARCHITECTURES.map(({ arch, machine }) => {
    const build = install.builds[arch];

    return `  ${machine}) archive=${quoted(build.ARCHIVE)} bytes=${build.BYTES} sha512=${quoted(build.SHA512)} ;;`;
  });

  return [
    "set -eu",
    `folder=${quoted(install.folder)}`,
    `binary=${quoted(install.binary)}`,
    `link=${quoted(install.link)}`,
    'if [ ! -x "$binary" ]; then',
    'case "$(uname -m)" in',
    ...builds,
    `  *) echo "${name} is pinned for no $(uname -m) build" >&2; exit 1 ;;`,
    "esac",
    'mkdir -p "$folder"',
    'work=$(mktemp -d "$folder/.fetch.XXXXXX")',
    "trap 'rm -rf \"$work\"' EXIT",
    'curl --fail --silent --show-error --location --max-filesize "$bytes" --output "$work/cli.tar.gz" "$archive"',
    `if [ "$(stat -c %s "$work/cli.tar.gz")" != "$bytes" ]; then echo "${name}'s tarball is not the pinned size" >&2; exit 1; fi`,
    `if ! echo "$sha512  $work/cli.tar.gz" | sha512sum --check --status; then echo "${name}'s tarball is not the pinned SHA-512" >&2; exit 1; fi`,
    ...install.unpack,
    `chmod 0755 "$work"/${quoted(install.unpacked)}`,
    `mv -f "$work"/${quoted(install.unpacked)} "$binary"`,
    "fi",
    'mkdir -p "$(dirname "$link")"',
    'ln -sfn "$binary" "$link"',
    'echo "$binary"',
  ].join("\n");
}
