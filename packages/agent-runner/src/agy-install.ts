/**
 * agy-install.ts -- the one way a sandbox gets Google's Antigravity CLI (`agy`): a shell script, run as root, that fetches the pinned build from Google's own address, checks its size and SHA-512, keeps its binary, and links it as `agy`; read by the runner and by every other sandbox that needs `agy` alike.
 *
 * `agy`'s terms grant no right to redistribute it, so no image of ours
 * carries it (`AGY_PIN`). A sandbox runs this script as root
 * (`sudo -n sh -c`) before it runs `agy`. Where the pinned build is
 * already kept it only links it. Otherwise it downloads the build for the
 * machine's architecture into a folder of its own beside the kept ones,
 * refuses it unless its size and SHA-512 are the pin's, unpacks the binary
 * alone, and moves it into its build's folder in one rename, so a
 * half-written binary is never kept and two scripts racing keep one whole
 * binary. The build's folder holding the binary is the mark that it was
 * checked. The script prints the binary's path last, and exits non-zero,
 * saying why on stderr, where it kept nothing. It needs `sh`, `curl`,
 * `sha512sum`, `stat`, `tar`, `ln`, and `uname`, which the agents' image
 * carries.
 */

import { AGY_PIN, type AgyBuild } from "./pins.js";

/** The pin a script installs: what of `AGY_PIN` it reads. */
export interface AgyInstall {
  readonly VERSION: string;
  readonly BUILD: string;
  readonly DIRECTORY: string;
  readonly BINARY: string;
  readonly MEMBER: string;
  readonly LINK: string;
  readonly BUILDS: { readonly x64: AgyBuild; readonly arm64: AgyBuild };
}

/** Each architecture a build is pinned for, by Node's name and by `uname -m`'s. */
const ARCHITECTURES = [
  { arch: "x64", machine: "x86_64" },
  { arch: "arm64", machine: "aarch64" },
] as const;

/** A value quoted for `sh`, whatever it holds. */
function quoted(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

/** The folder a pinned build is kept in: its release and build id, so a release Google builds again is fetched again. */
function keptFolder(pin: AgyInstall): string {
  return `${pin.DIRECTORY}/${pin.VERSION}-${pin.BUILD}`;
}

/** The kept binary's path once the pinned build is installed. */
export function agyPath(pin: AgyInstall = AGY_PIN): string {
  return `${keptFolder(pin)}/${pin.BINARY}`;
}

/** The script that keeps the pinned build and links it, as `sudo -n sh -c` runs it. */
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
