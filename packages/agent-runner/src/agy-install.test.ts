/**
 * agy-install.test.ts -- the install script run by `sh` against a tarball on the test's own disk: a build that matches its pin kept once and linked, and one that does not refused with nothing kept.
 */

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "vitest";
import { type AgyInstall, agyInstallScript, agyPath } from "./agy-install.js";

const folders: string[] = [];

/**
 * The script runs where the agents' image does, on Linux: off it, `uname -m`
 * names no pinned build (Apple silicon's `arm64`), and BSD's `stat` takes no
 * `-c`, so a Mac runs neither case.
 */
const LINUX = process.platform === "linux";

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A tarball holding a stand-in `antigravity` in a folder of the test's own, and a pin of it that `tamper` may change. */
function pinnedTarball(
  tamper: (build: AgyInstall["BUILDS"]["x64"]) => AgyInstall["BUILDS"]["x64"],
) {
  const root = mkdtempSync(join(tmpdir(), "agy-install-"));
  folders.push(root);
  writeFileSync(join(root, "antigravity"), "#!/bin/sh\necho agy 9.9.9\n", { mode: 0o755 });
  execFileSync("tar", ["-czf", "cli.tar.gz", "antigravity"], { cwd: root });
  const tarball = readFileSync(join(root, "cli.tar.gz"));

  const build = tamper({
    ARCHIVE: `file://${join(root, "cli.tar.gz")}`,
    BYTES: tarball.byteLength,
    SHA512: createHash("sha512").update(tarball).digest("hex"),
  });

  const pin: AgyInstall = {
    VERSION: "9.9.9",
    BUILD: "1",
    DIRECTORY: join(root, "opt", "agy"),
    BINARY: "agy",
    MEMBER: "antigravity",
    LINK: join(root, "bin", "agy"),
    BUILDS: { x64: build, arm64: build },
  };

  return { root, pin };
}

it.runIf(LINUX)(
  "keeps a build that matches its pin, links it, and fetches nothing once it is kept",
  () => {
    const { root, pin } = pinnedTarball((build) => build);

    const first = execFileSync("sh", ["-c", agyInstallScript(pin)], { encoding: "utf8" });

    assert.equal(first.trim(), agyPath(pin));
    assert.equal(readlinkSync(pin.LINK), agyPath(pin));
    assert.equal(execFileSync(pin.LINK, { encoding: "utf8" }), "agy 9.9.9\n");
    // With the tarball gone, a second run still answers the kept binary.
    rmSync(join(root, "cli.tar.gz"));
    const again = execFileSync("sh", ["-c", agyInstallScript(pin)], { encoding: "utf8" });
    assert.equal(again.trim(), agyPath(pin));
  },
);

it.runIf(LINUX)(
  "refuses a build whose SHA-512 is not its pin's, keeping and linking nothing",
  () => {
    const { pin } = pinnedTarball((build) => ({ ...build, SHA512: "0".repeat(128) }));

    const run = spawnSync("sh", ["-c", agyInstallScript(pin)], { encoding: "utf8" });

    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /not the pinned SHA-512/);
    assert.ok(!existsSync(agyPath(pin)));
    assert.ok(!existsSync(pin.LINK));
  },
);
