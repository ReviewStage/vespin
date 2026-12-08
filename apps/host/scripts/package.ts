import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  type AgentToolPin,
  NODE_LINUX_PINS,
  NODE_MAC_PIN,
  SMOLVM_LINUX_PINS,
  SMOLVM_MAC_PIN,
} from "@repo/agent-runner/pins";
import { DEVICE_ARCH, DEVICE_PLATFORM, type DeviceArch } from "@repo/features/device-agent-wire";
import {
  HOST_SMOLVM,
  HOST_TARGET,
  type HostTarget,
  hostTarballName,
} from "@repo/features/host-release";
import { pinnedArchive, sha256 } from "./pinned-archive.js";
import {
  packedRelease,
  type ReleaseSources,
  ROOT_FOLDER,
  stagedRelease,
} from "./release-layout.js";
import { stagedSmolvm } from "./smolvm-layout.js";

const APP = join(import.meta.dirname, "..");
const REPOSITORY = join(APP, "..", "..");

const RELEASE = join(APP, "dist", "release");

const LINUX_TARGETS: Readonly<Record<DeviceArch, HostTarget>> = {
  [DEVICE_ARCH.X64]: HOST_TARGET.LINUX_X64,
  [DEVICE_ARCH.ARM64]: HOST_TARGET.LINUX_ARM64,
};

const USAGE = "usage: package.ts (--arch x64|arm64 | --os darwin --arch arm64) [--folder <path>]";

const SOURCES: ReleaseSources = {
  daemon: join(APP, "dist", "vespin-host.mjs"),
  runner: join(REPOSITORY, "packages", "agent-runner", "dist", "agent-runner.mjs"),
  command: join(APP, "scripts", "vespin-host.sh"),
  license: join(REPOSITORY, "LICENSE"),
  notice: join(REPOSITORY, "NOTICE"),
};

async function fetchPinned(pin: AgentToolPin, folder: string, scratch: string): Promise<void> {
  const archive = await pinnedArchive(pin);
  const saved = join(scratch, `${pin.NAME}.tgz`);
  writeFileSync(saved, archive);
  const members = pin.MEMBERS.map((member) => `${pin.ROOT}/${member}`);
  execFileSync("tar", ["-xzf", saved, "-C", scratch, ...members]);

  for (const member of pin.MEMBERS) {
    mkdirSync(dirname(join(folder, member)), { recursive: true });
    copyFileSync(join(scratch, pin.ROOT, member), join(folder, member));
    chmodSync(join(folder, member), 0o755);
  }
}

interface ReleasePins {
  readonly node: AgentToolPin;
  readonly smolvm: AgentToolPin;
}

async function stage(root: string, pins: ReleasePins): Promise<void> {
  const scratch = join(dirname(root), ".scratch");
  stagedRelease(root, SOURCES);
  mkdirSync(scratch, { recursive: true });
  await fetchPinned(pins.node, join(root, "node"), scratch);
  await stagedSmolvm(pins.smolvm, join(root, HOST_SMOLVM.FOLDER), scratch);
  rmSync(scratch, { recursive: true, force: true });
}

async function packageTarball(target: HostTarget, pins: ReleasePins): Promise<void> {
  // SAFETY: this is the workspace's own package.json, which carries the version the tarball is named for.
  const { version } = JSON.parse(readFileSync(join(APP, "package.json"), "utf8")) as {
    version: string;
  };

  const name = hostTarballName(version, target);
  const staging = join(RELEASE, target);
  rmSync(staging, { recursive: true, force: true });
  await stage(join(staging, ROOT_FOLDER), pins);
  const tarball = join(RELEASE, name);
  packedRelease(staging, tarball);
  rmSync(staging, { recursive: true, force: true });
  const digest = sha256(readFileSync(tarball));
  writeFileSync(`${tarball}.sha256`, `${digest}  ${name}\n`);
  process.stdout.write(`${name} ${digest}\n`);
}

type ReleaseTargetResult = {
  target: HostTarget;
  pins: ReleasePins;
};

function releaseTarget(values: { os?: string; arch?: string }): ReleaseTargetResult {
  if (values.os === DEVICE_PLATFORM.DARWIN) {
    if (values.arch !== DEVICE_ARCH.ARM64) throw new Error(USAGE);

    return {
      target: HOST_TARGET.DARWIN_ARM64,
      pins: { node: NODE_MAC_PIN, smolvm: SMOLVM_MAC_PIN },
    };
  }

  const arch = Object.values(DEVICE_ARCH).find((each): each is DeviceArch => each === values.arch);

  if (arch === undefined || (values.os !== undefined && values.os !== DEVICE_PLATFORM.LINUX)) {
    throw new Error(USAGE);
  }

  return {
    target: LINUX_TARGETS[arch],
    pins: { node: NODE_LINUX_PINS[arch], smolvm: SMOLVM_LINUX_PINS[arch] },
  };
}

async function main(): Promise<void> {
  const given = process.argv.slice(2);

  const { values } = parseArgs({
    args: given[0] === "--" ? given.slice(1) : given,
    options: { arch: { type: "string" }, os: { type: "string" }, folder: { type: "string" } },
  });

  const { target, pins } = releaseTarget(values);

  if (values.folder === undefined) {
    await packageTarball(target, pins);

    return;
  }

  await stage(resolve(values.folder), pins);
}

await main();
