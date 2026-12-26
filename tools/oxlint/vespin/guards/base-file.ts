import { execFileSync } from "node:child_process";
import { env } from "node:process";

import { Schema } from "effect";

import { type Baseline, BaselineSchema } from "../shared/baseline.ts";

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

export function baselineAt(variable: string, root: string, file: string): Baseline | undefined {
  const base = baseCommit(variable, root);
  const before = base === undefined ? undefined : fileAt(root, base, file);
  if (before === undefined) return undefined;
  return Schema.decodeUnknownSync(Schema.fromJsonString(BaselineSchema))(before);
}

function git(root: string, args: readonly string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" });
}
