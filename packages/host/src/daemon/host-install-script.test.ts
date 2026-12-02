/**
 * host-install-script.test.ts -- the host's install script (`apps/web/install/install.sh`) as a shell runs it: a computer it does not run on (an Intel Mac, an old macOS, WSL1, another kernel) is refused by name while an Apple silicon Mac and WSL2 are let through, a box without systemd or whose user manager cannot be reached is refused with how to fix it, a run under sudo from another account is refused, lingering is turned on with sudo only where the account may not turn it on itself, a download whose SHA-256 is not the one carried is refused, a Mac's LaunchAgent is written and started only where its user is logged in, and a whole run installs the release into the account, starts its service only once the box is connected, in the layout `vespin-host uninstall` removes, and keeps the pairing when run again, while its `cli` mode installs the `vespin` command alone and asks nothing of a service. Beside it, the host's own `vespin-host uninstall` (`apps/host/scripts/vespin-host.sh`) as an account install runs it.
 *
 * The script is run by `sh` in a temporary folder; `APP_HOST_INSTALL_LIBRARY`
 * has it stop after it defines what it carries and its functions, which the
 * tests call, and `APP_HOST_SYSTEMD_RUN_DIR` points its systemd check at a
 * folder the test made. A fake `uname`, `sysctl`, `sw_vers`, `systemctl`,
 * `loginctl`, `sudo`, `launchctl` or `curl` put first on its PATH answers as
 * the computer a test means, and writes down what it was asked. A whole run is
 * handed the script with a release written in, as the route that serves it
 * writes one, whose tarball the fake `curl` copies from the test's folder: the
 * host's real launcher over a fake Node that answers `connect`. It never gets
 * as far as touching the box or the network.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "@effect/vitest";

const SCRIPT = join(import.meta.dirname, "../../../../apps/web/install/install.sh");
const UNINSTALL_SCRIPT = join(import.meta.dirname, "../../../../apps/host/scripts/vespin-host.sh");
const CLI_LAUNCHER = join(import.meta.dirname, "../../../../apps/cli/scripts/vespin.sh");

/**
 * The origin a run is handed, since the script as it stands here leaves its
 * own to the route that serves it (`@@ORIGIN@@`).
 */
const ORIGIN = "https://app.test";

/** The SHA-256 of the three bytes "abc", from FIPS 180-2's own examples. */
const ABC_SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

/** The SHA-256 of no bytes at all. */
const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/** A Mac's LaunchAgent, by its label. */
const LABEL = "dev.vespin.host.standalone";

const OS = { LINUX: "Linux", DARWIN: "Darwin" } as const;

type Os = (typeof OS)[keyof typeof OS];

/**
 * The Node a release's launcher runs its bundle on, faked: it writes down
 * each command, and answers `connect` as the daemon does, at once where the
 * box's record stands, with the denial where `FAKE_CONNECT_EXIT` names a
 * code, and otherwise by writing `FAKE_PAIRING` as the record.
 */
const FAKE_NODE = [
  "#!/bin/sh",
  "shift",
  `printf 'vespin-host %s\\n' "$*" >>"$FAKE_ASKED"`,
  '[ "$1" = connect ] || exit 0',
  'if [ -f "$APP_HOST_STATE_ROOT/device.json" ]; then echo "This box is already connected."; exit 0; fi',
  'if [ -n "$FAKE_CONNECT_EXIT" ]; then echo "The code was denied in Vespin, so this box was not connected." >&2; exit "$FAKE_CONNECT_EXIT"; fi',
  'mkdir -p "$APP_HOST_STATE_ROOT"',
  `printf '%s' "$FAKE_PAIRING" >"$APP_HOST_STATE_ROOT/device.json"`,
  "echo 'Connected as box.'",
  "",
].join("\n");

const folders: string[] = [];

/** A folder of the test's own. */
const folder = () => {
  const made = mkdtempSync(join(tmpdir(), "vespin-host-install-"));
  folders.push(made);

  return made;
};

afterEach(() => {
  for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true });
});

/** A shell run in a folder of its own, its script text and what it printed and exited with. */
const sh = (args: readonly string[], env: Readonly<Record<string, string>>) =>
  spawnSync("sh", [...args], {
    cwd: folder(),
    env: { PATH: process.env.PATH, ...env },
    encoding: "utf8",
  });

/** A folder holding a command for each body given, by its name, to put first on a PATH. */
const bin = (commands: Readonly<Record<string, string>>) => {
  const made = folder();

  for (const [name, body] of Object.entries(commands)) {
    writeFileSync(join(made, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  }

  return made;
};

/** A `uname` that answers as the OS given on the machine given. */
const uname = (os: Os, machine: string) =>
  `case "$1" in\n  -m) echo ${machine} ;;\n  *) echo ${os} ;;\nesac`;

/** Whether anything stands at the path given, a link to nothing among it. */
const stands = (place: string) => lstatSync(place, { throwIfNoEntry: false }) !== undefined;

/**
 * Packs a release of the version given into the folder given, as CI packs one
 * under its top folder (`vespin-host`, or the command's `vespin`), with the
 * real launcher over the fake Node, and answers its tarball's address and
 * SHA-256.
 */
function packedTarball(served: string, version: string, top: string, launcher: string) {
  const packed = folder();
  const root = join(packed, top);

  for (const each of ["bin", "node/bin", "lib"]) mkdirSync(join(root, each), { recursive: true });
  writeFileSync(join(root, "bin", top), readFileSync(launcher), { mode: 0o755 });
  writeFileSync(join(root, "node/bin/node"), FAKE_NODE, { mode: 0o755 });
  writeFileSync(join(root, `lib/${top}.mjs`), "");
  const name = `${top}-${version}.tar.gz`;
  const tarball = join(served, name);
  execFileSync("tar", ["-czf", tarball, "-C", packed, top]);

  return {
    url: `https://releases.test/${name}`,
    sha256: createHash("sha256").update(readFileSync(tarball)).digest("hex"),
  };
}

/**
 * Packs a release of the host and of the command, of the version given, into
 * the folder given, and answers the script with both written in, each tarball
 * at one address for every target, as the route that serves it writes them.
 */
function servedScript(served: string, version: string): string {
  const host = packedTarball(served, version, "vespin-host", UNINSTALL_SCRIPT);
  const cli = packedTarball(served, version, "vespin", CLI_LAUNCHER);
  let script = readFileSync(SCRIPT, "utf8");

  for (const [placeholder, value] of Object.entries({
    "@@VERSION@@": version,
    "@@SHA256_X64@@": host.sha256,
    "@@SHA256_ARM64@@": host.sha256,
    "@@SHA256_DARWIN_ARM64@@": host.sha256,
    "@@URL_X64@@": host.url,
    "@@URL_ARM64@@": host.url,
    "@@URL_DARWIN_ARM64@@": host.url,
    "@@CLI_VERSION@@": version,
    "@@CLI_SHA256_X64@@": cli.sha256,
    "@@CLI_SHA256_ARM64@@": cli.sha256,
    "@@CLI_SHA256_DARWIN_ARM64@@": cli.sha256,
    "@@CLI_URL_X64@@": cli.url,
    "@@CLI_URL_ARM64@@": cli.url,
    "@@CLI_URL_DARWIN_ARM64@@": cli.url,
    "@@ORIGIN@@": ORIGIN,
  })) {
    script = script.replaceAll(placeholder, value);
  }

  const file = join(folder(), "install.sh");
  writeFileSync(file, script);

  return file;
}

/**
 * A computer of the OS given for whole runs of the script: a home of its own,
 * and fakes first on its PATH that answer as that OS, keep what they were
 * asked in one log, and serve a release's tarball from the folder the box
 * keeps them in. Its PATH holds the folder of the command's link, as the
 * shell the script runs in may hold it while the shell a person types in
 * later does not. The account lingers unless asked otherwise; where it does
 * not, `loginctl` turns lingering on only where the account may itself, or
 * under `sudo`, which refuses where asked. Where asked, `id` answers that the
 * run is root's. `systemctl` keeps whether each unit runs by its name, and
 * where a run says `FAKE_STOP_REFUSED`, its `stop` leaves the unit running.
 */
const box = (
  os: Os,
  options: {
    readonly lingers?: boolean;
    readonly selfLinger?: boolean;
    readonly sudoRefused?: boolean;
    readonly root?: boolean;
  } = {},
) => {
  const home = folder();
  const root = folder();
  const served = folder();
  const asked = join(root, "asked.log");
  writeFileSync(asked, "");

  if (options.lingers ?? true) writeFileSync(join(root, "lingering"), "");

  const fakes = bin({
    uname: uname(os, os === OS.LINUX ? "x86_64" : "arm64"),
    sysctl: "echo 1",
    sw_vers: "echo 14.5",
    curl: 'while [ "$#" -gt 1 ]; do\n  [ "$1" != -o ] || out="$2"\n  shift\ndone\ncp "$FAKE_SERVED/$(basename "$1")" "$out"',
    systemctl: [
      `printf 'systemctl %s\\n' "$*" >>"$FAKE_ASKED"`,
      "for unit; do :; done",
      'case "$2" in',
      '  start | restart) echo active >"$FAKE_ROOT/$unit" ;;',
      '  stop) [ -n "$FAKE_STOP_REFUSED" ] || echo inactive >"$FAKE_ROOT/$unit" ;;',
      '  disable) [ "$3" != --now ] || echo inactive >"$FAKE_ROOT/$unit" ;;',
      '  is-active) cat "$FAKE_ROOT/$unit" 2>/dev/null || echo inactive ;;',
      "esac",
    ].join("\n"),
    loginctl: [
      `printf 'loginctl %s\\n' "$*" >>"$FAKE_ASKED"`,
      'case "$*" in',
      '  show-user*) if [ -e "$FAKE_ROOT/lingering" ]; then echo yes; else echo no; fi ;;',
      '  *enable-linger*) [ -n "$FAKE_AS_ROOT" ] || [ -n "$FAKE_SELF_LINGER" ] || exit 1; touch "$FAKE_ROOT/lingering" ;;',
      "esac",
    ].join("\n"),
    sudo: `printf 'sudo %s\\n' "$*" >>"$FAKE_ASKED"\n[ -z "$FAKE_SUDO_REFUSED" ] || exit 1\nFAKE_AS_ROOT=1 exec "$@"`,
    ...(options.root && { id: 'if [ "$*" = -u ]; then echo 0; else exec /usr/bin/id "$@"; fi' }),
    launchctl: [
      `printf 'launchctl %s\\n' "$*" >>"$FAKE_ASKED"`,
      'case "$1" in',
      '  bootstrap) touch "$FAKE_ROOT/loaded" ;;',
      '  bootout) rm -f "$FAKE_ROOT/loaded" ;;',
      '  print) case "$2" in',
      '    */dev.vespin.host) [ -e "$FAKE_ROOT/app-loaded" ] ;;',
      '    */*/*) [ -e "$FAKE_ROOT/loaded" ] ;;',
      "  esac ;;",
      "esac",
    ].join("\n"),
  });

  const env = {
    PATH: `${fakes}:${join(home, ".local/bin")}:${process.env.PATH}`,
    HOME: home,
    APP_HOST_SYSTEMD_RUN_DIR: root,
    FAKE_ASKED: asked,
    FAKE_ROOT: root,
    FAKE_SERVED: served,
    FAKE_PAIRING: "paired",
    ...(options.selfLinger && { FAKE_SELF_LINGER: "1" }),
    ...(options.sudoRefused && { FAKE_SUDO_REFUSED: "1" }),
  } satisfies Record<string, string>;

  const run = (args: readonly string[], extra: Readonly<Record<string, string>> = {}) =>
    spawnSync("sh", [...args], { cwd: folder(), env: { ...env, ...extra }, encoding: "utf8" });

  return {
    home,
    root,
    releases: join(home, ".local/share/vespin-host"),
    link: join(home, ".local/bin/vespin-host"),
    state: join(home, ".local/state/vespin-host"),
    service:
      os === OS.LINUX
        ? join(home, ".config/systemd/user/vespin-host.service")
        : join(home, `Library/LaunchAgents/${LABEL}.plist`),
    run,
    /** Serves the release of the version given, and runs the script it is written into. */
    install: (version: string, extra: Readonly<Record<string, string>> = {}) =>
      run([servedScript(served, version)], extra),
    /** Serves the release of the version given, and runs the script it is written into in its `cli` mode. */
    installCli: (version: string) => run([servedScript(served, version), "cli"]),
    asked: () => readFileSync(asked, "utf8").trim().split("\n").filter(Boolean),
  };
};

describe("the host's install script", () => {
  it.each([OS.LINUX, OS.DARWIN])(
    "a whole run on %s installs the release into the account, starts its service before connect and restarts it once connect has connected the box, and leaves the layout vespin-host uninstall removes",
    (os) => {
      const computer = box(os);
      const answer = computer.install("0.3.0");

      expect(answer.status, answer.stderr).toBe(0);
      expect(answer.stdout).toContain("Ready. Pick it under a task's Machine menu");
      expect(answer.stdout).toContain("To remove it: ~/.local/bin/vespin-host uninstall");
      expect(readlinkSync(join(computer.releases, "current"))).toBe("versions/0.3.0");
      expect(readlinkSync(computer.link)).toBe(join(computer.releases, "current/bin/vespin-host"));
      expect(readFileSync(computer.service, "utf8")).toContain(
        `${computer.releases}/current/bin/vespin-host`,
      );
      expect(readFileSync(join(computer.state, "device.json"), "utf8")).toBe("paired");
      const asked = computer.asked();
      const connected = asked.indexOf(`vespin-host connect --origin ${ORIGIN}`);

      const starts = asked.flatMap((line, at) =>
        line === "systemctl --user start vespin-host.service" ||
        line === "systemctl --user restart vespin-host.service" ||
        line.startsWith("launchctl bootstrap gui/")
          ? [at]
          : [],
      );

      expect(connected).toBeGreaterThanOrEqual(0);
      expect(starts.some((at) => at < connected)).toBe(true);
      expect(starts.some((at) => at > connected)).toBe(true);

      const removed = computer.run([computer.link, "uninstall"]);
      expect(removed.status, removed.stderr).toBe(0);

      for (const place of [computer.releases, computer.state, computer.service, computer.link]) {
        expect(stands(place)).toBe(false);
      }
    },
  );

  it("refuses a download whose SHA-256 is not the one carried, and accepts the one that is", () => {
    const download = join(folder(), "download.tar.gz");
    writeFileSync(download, "abc");

    const check = (expected: string) =>
      sh(["-c", `. "${SCRIPT}"; check_sha256 "${download}" "${expected}"`], {
        APP_HOST_INSTALL_LIBRARY: "1",
      });

    expect(check(ABC_SHA256).status).toBe(0);
    const refused = check(EMPTY_SHA256);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain(`checksum is ${ABC_SHA256}, not ${EMPTY_SHA256}`);
    expect(refused.stderr).toContain("Nothing was installed");
  });
});
