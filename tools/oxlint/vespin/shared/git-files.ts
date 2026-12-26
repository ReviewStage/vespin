import { spawnSync } from "node:child_process";

export const UNTRACKED_TOO = ["--cached", "--others", "--exclude-standard"] as const;

export function gitFiles(root: string, args: readonly string[] = []): readonly string[] {
  const listed = spawnSync("git", ["ls-files", "-z", ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr}`);
  return listed.stdout.split("\0").filter((file) => file !== "");
}
