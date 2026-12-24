import { execFileSync } from "node:child_process";
import { env } from "node:process";

export function baseCommit(variable: string, root: string): string | undefined {
  const base = env[variable];
  if (base === undefined || base === "") return undefined;
  try {
    git(root, ["rev-parse", "--verify", "--quiet", `${base}^{commit}`]);
  } catch {
    throw new Error(`${variable} names ${base}, which is no commit this checkout holds`);
  }
  return base;
}

export function fileAt(root: string, commit: string, file: string): string | undefined {
  const object = `${commit}:${file}`;
  try {
    git(root, ["cat-file", "-e", object]);
  } catch {
    return undefined;
  }
  return git(root, ["show", object]);
}

function git(root: string, args: readonly string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" });
}
