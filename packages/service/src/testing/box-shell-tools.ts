import { execFileSync } from "node:child_process";

const BOX_SHELL_TOOLS = ["flock", "timeout"] as const;

const missingTools = (): readonly string[] =>
  BOX_SHELL_TOOLS.filter((tool) => {
    try {
      execFileSync("sh", ["-c", 'command -v "$1"', "box-tool", tool], { stdio: "ignore" });

      return false;
    } catch {
      return true;
    }
  });

export function boxShellToolsOnPath(): void {
  const missing = missingTools();

  if (missing.length > 0) {
    throw new Error(
      `these tests run the sandbox's own shell scripts, which need util-linux's flock and coreutils' timeout on PATH as the Linux box has them; missing: ${missing.join(", ")}`,
    );
  }
}
