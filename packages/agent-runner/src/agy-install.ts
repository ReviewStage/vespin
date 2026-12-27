import { AGY_PIN } from "./pins.js";

const ARCHITECTURES = [
  { arch: "x64", machine: "x86_64" },
  { arch: "arm64", machine: "aarch64" },
] as const;

export function quoted(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

const KEPT_FOLDER = `${AGY_PIN.DIRECTORY}/${AGY_PIN.VERSION}-${AGY_PIN.BUILD}`;

export function agyPath(): string {
  return `${KEPT_FOLDER}/${AGY_PIN.BINARY}`;
}

export function agyInstallScript(): string {
  const builds = ARCHITECTURES.map(({ arch, machine }) => {
    const build = AGY_PIN.BUILDS[arch];

    return `  ${machine}) archive=${quoted(build.ARCHIVE)} bytes=${build.BYTES} sha512=${quoted(build.SHA512)} ;;`;
  });

  return [
    "set -eu",
    `folder=${quoted(KEPT_FOLDER)}`,
    `binary=${quoted(agyPath())}`,
    `link=${quoted(AGY_PIN.LINK)}`,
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
    `tar -xzf "$work/cli.tar.gz" -C "$work" ${quoted(AGY_PIN.MEMBER)}`,
    `chmod 0755 "$work"/${quoted(AGY_PIN.MEMBER)}`,
    `mv -f "$work"/${quoted(AGY_PIN.MEMBER)} "$binary"`,
    "fi",
    'mkdir -p "$(dirname "$link")"',
    'ln -sfn "$binary" "$link"',
    'echo "$binary"',
  ].join("\n");
}
