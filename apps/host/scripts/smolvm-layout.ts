import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentToolPin } from "@repo/agent-runner/pins";
import { pinnedArchive } from "@repo/agent-runner/release-packaging";
import { HOST_SMOLVM } from "@repo/features/host-release";

const ROOTFS_FOLDER = "agent-rootfs";

export async function stagedSmolvm(
  pin: AgentToolPin,
  folder: string,
  scratch: string,
): Promise<void> {
  const saved = join(scratch, `${pin.NAME}.tgz`);
  writeFileSync(saved, await pinnedArchive(pin));
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const members = pin.MEMBERS.map((member) => `${pin.ROOT}/${member}`);
  execFileSync("tar", ["-xzf", saved, "-C", folder, "--strip-components=1", ...members]);
  execFileSync("tar", ["-cf", join(folder, HOST_SMOLVM.AGENT_ROOTFS), "-C", folder, ROOTFS_FOLDER]);
  rmSync(join(folder, ROOTFS_FOLDER), { recursive: true, force: true });
}
