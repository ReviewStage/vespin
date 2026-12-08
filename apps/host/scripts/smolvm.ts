import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SMOLVM_LINUX_PINS, SMOLVM_MAC_PIN } from "@repo/agent-runner/pins";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { HOST_SMOLVM } from "@repo/features/host-release";
import { stagedSmolvm } from "./smolvm-layout.js";

const FOLDER = join(import.meta.dirname, "..", HOST_SMOLVM.FOLDER);

const ENTITLEMENTS = [
  "com.apple.security.hypervisor",
  "com.apple.security.cs.allow-jit",
  "com.apple.security.cs.disable-library-validation",
] as const;

function entitlementsPlist(): string {
  const keys = ENTITLEMENTS.map((key) => `\t<key>${key}</key>\n\t<true/>`).join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${keys}
</dict>
</plist>
`;
}

function thisMachinePin() {
  if (process.platform === DEVICE_PLATFORM.DARWIN && process.arch === DEVICE_ARCH.ARM64) {
    return SMOLVM_MAC_PIN;
  }

  if (process.platform === DEVICE_PLATFORM.LINUX && process.arch === DEVICE_ARCH.X64) {
    return SMOLVM_LINUX_PINS.x64;
  }

  if (process.platform === DEVICE_PLATFORM.LINUX && process.arch === DEVICE_ARCH.ARM64) {
    return SMOLVM_LINUX_PINS.arm64;
  }

  throw new Error(
    `smolvm runs on an Apple silicon Mac or Linux, not ${process.platform}-${process.arch}`,
  );
}

async function main(): Promise<void> {
  const scratch = mkdtempSync(join(tmpdir(), "vespin-smolvm-"));

  try {
    await stagedSmolvm(thisMachinePin(), FOLDER, scratch);

    if (process.platform === DEVICE_PLATFORM.DARWIN) {
      const plist = join(scratch, "smolvm.entitlements");
      writeFileSync(plist, entitlementsPlist());
      execFileSync("codesign", [
        "--force",
        "--sign",
        "-",
        "--entitlements",
        plist,
        join(FOLDER, HOST_SMOLVM.BINARY),
      ]);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  process.stdout.write(`smolvm is ready at ${FOLDER}\n`);
}

await main();
