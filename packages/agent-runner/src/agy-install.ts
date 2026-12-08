import { AGY_PIN, type AgyBuild } from "./pins.js";

export interface AgyInstall {
  readonly VERSION: string;
  readonly BUILD: string;
  readonly DIRECTORY: string;
  readonly BINARY: string;
  readonly MEMBER: string;
  readonly LINK: string;
  readonly BUILDS: { readonly x64: AgyBuild; readonly arm64: AgyBuild };
}

const ARCHITECTURES = [
  { arch: "x64", machine: "x86_64" },
  { arch: "arm64", machine: "aarch64" },
] as const;

export function quoted(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

function keptFolder(pin: AgyInstall): string {
  return `${pin.DIRECTORY}/${pin.VERSION}-${pin.BUILD}`;
}

export function agyPath(pin: AgyInstall = AGY_PIN): string {
  return `${keptFolder(pin)}/${pin.BINARY}`;
}

export function agyInstallScript(pin: AgyInstall = AGY_PIN): string {
  const builds = ARCHITECTURES.map(({ arch, machine }) => {
    const build = pin.BUILDS[arch];

    return `  ${machine}) archive=${quoted(build.ARCHIVE)} bytes=${build.BYTES} sha512=${quoted(build.SHA512)} ;;`;
  });

  return [
    "set -eu",
    `folder=${quoted(keptFolder(pin))}`,
    `binary=${quoted(agyPath(pin))}`,
    `link=${quoted(pin.LINK)}`,
    'if [ ! -x "$binary" ]; then',
    'case "$(uname -m)" in',
    ...builds,
    '  *) echo "agy is pinned for no $(uname -m) build" >&2; exit 1 ;;',
    "esac",
    'mkdir -p "$folder"',
    'work=$(mktemp -d "$folder/.fetch.XXXXXX")',
    "trap 'rm -rf \"$work\"' EXIT",
    'curl --fail --silent --show-error --location --max-filesize "$bytes" --output "$work/cli.tar.gz" "$archive"',
    'if [ "$(stat -c %s "$work/cli.tar.gz")" != "$bytes" ]; then echo "agy\'s tarball is not the pinned size" >&2; exit 1; fi',
    'if ! echo "$sha512  $work/cli.tar.gz" | sha512sum --check --status; then echo "agy\'s tarball is not the pinned SHA-512" >&2; exit 1; fi',
    `tar -xzf "$work/cli.tar.gz" -C "$work" ${quoted(pin.MEMBER)}`,
    `chmod 0755 "$work"/${quoted(pin.MEMBER)}`,
    `mv -f "$work"/${quoted(pin.MEMBER)} "$binary"`,
    "fi",
    'mkdir -p "$(dirname "$link")"',
    'ln -sfn "$binary" "$link"',
    'echo "$binary"',
  ].join("\n");
}
