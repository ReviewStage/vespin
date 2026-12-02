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

const ORIGIN = "https://app.test";

const ABC_SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

const LABEL = "dev.vespin.host.standalone";

const OS = { LINUX: "Linux", DARWIN: "Darwin" } as const;

type Os = (typeof OS)[keyof typeof OS];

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

const folder = () => {
  const made = mkdtempSync(join(tmpdir(), "vespin-host-install-"));
  folders.push(made);

  return made;
};

afterEach(() => {
  for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true });
});

const sh = (args: readonly string[], env: Readonly<Record<string, string>>) =>
  spawnSync("sh", [...args], {
    cwd: folder(),
    env: { PATH: process.env.PATH, ...env },
    encoding: "utf8",
  });

const bin = (commands: Readonly<Record<string, string>>) => {
  const made = folder();

  for (const [name, body] of Object.entries(commands)) {
    writeFileSync(join(made, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  }

  return made;
};

const uname = (os: Os, machine: string) =>
  `case "$1" in\n  -m) echo ${machine} ;;\n  *) echo ${os} ;;\nesac`;

const stands = (place: string) => lstatSync(place, { throwIfNoEntry: false }) !== undefined;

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
    install: (version: string, extra: Readonly<Record<string, string>> = {}) =>
      run([servedScript(served, version)], extra),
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
