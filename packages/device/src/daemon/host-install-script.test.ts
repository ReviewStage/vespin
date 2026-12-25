import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "@effect/vitest";

const SCRIPT = join(import.meta.dirname, "../../../../apps/web/install/install.sh");

const ABC_SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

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

describe("the host's install script", () => {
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

  it("refuses a Linux root login, not under sudo, as the account to run agents for", () => {
    const bin = folder();
    writeFileSync(join(bin, "id"), "#!/bin/sh\necho 0\n", { mode: 0o755 });
    writeFileSync(join(bin, "uname"), "#!/bin/sh\necho Linux\n", { mode: 0o755 });

    const refused = sh(["-c", `. "${SCRIPT}"; require_own_account`], {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: folder(),
      APP_HOST_INSTALL_LIBRARY: "1",
    });

    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("not as root");
  });
});
