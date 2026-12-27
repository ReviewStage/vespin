import { execFileSync } from "node:child_process";
import { basename, dirname } from "node:path";
import { env } from "node:process";
import { Schema } from "effect";

export function atBase<Read>(
  variable: string,
  file: string,
  schema: Schema.Codec<Read>,
): Read | undefined {
  const base = env[variable];

  if (base === undefined || base === "") return undefined;
  const object = `${base}:./${basename(file)}`;

  const git = (args: ReadonlyArray<string>) =>
    execFileSync("git", args, { cwd: dirname(file), encoding: "utf8", stdio: "pipe" });

  try {
    git(["rev-parse", "--verify", "--quiet", `${base}^{commit}`]);
  } catch {
    throw new Error(`${variable} names ${base}, which is no commit this checkout holds`);
  }

  try {
    git(["cat-file", "-e", object]);
  } catch {
    return undefined;
  }

  return Schema.decodeUnknownSync(Schema.fromJsonString(schema))(git(["show", object]));
}
