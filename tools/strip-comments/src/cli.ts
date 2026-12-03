import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { languageOf, ParseError, strippedSource } from "./languages.ts";
import { isExcludedPath, isGeneratedSource } from "./rules.ts";

const USAGE = "usage: pnpm --filter @repo/strip-comments strip [--check] <file or directory>...";
const EXIT = { CLEAN: 0, FOUND: 1, USAGE: 2, UNPARSED: 3 } as const;

type Outcome =
  | { readonly kind: "skipped" }
  | { readonly kind: "unparsed"; readonly reason: string }
  | {
      readonly kind: "stripped";
      readonly removed: number;
      readonly text: string;
      readonly changed: boolean;
    };

const git = (root: string, args: readonly string[]): string =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });

const filesUnder = (root: string, cwd: string, paths: readonly string[]): string[] => {
  const files = new Set<string>();

  for (const path of paths) {
    const relativePath = relative(root, resolve(cwd, path)) || ".";

    if (lstatSync(resolve(root, relativePath)).isDirectory()) {
      for (const file of git(root, ["ls-files", "-z", "--", relativePath]).split("\0"))
        if (file !== "") files.add(file);
    } else {
      files.add(relativePath);
    }
  }

  return [...files].sort();
};

const outcomeOf = async (root: string, file: string): Promise<Outcome> => {
  if (isExcludedPath(file)) return { kind: "skipped" };
  const stats = lstatSync(resolve(root, file), { throwIfNoEntry: false });

  if (stats === undefined || !stats.isFile()) return { kind: "skipped" };
  const source = readFileSync(resolve(root, file), "utf8");
  const language = languageOf(file, source);

  if (language === undefined || isGeneratedSource(source)) return { kind: "skipped" };

  try {
    const { text, removed } = await strippedSource(file, language, source);

    return { kind: "stripped", removed, text, changed: text !== source };
  } catch (error) {
    if (error instanceof ParseError) return { kind: "unparsed", reason: error.message };
    throw error;
  }
};

const run = async (argv: readonly string[]): Promise<number> => {
  const check = argv.includes("--check");
  const paths = argv.filter((arg) => arg !== "--check");

  if (paths.length === 0 || paths.some((path) => path.startsWith("-"))) {
    process.stderr.write(`${USAGE}\n`);

    return EXIT.USAGE;
  }

  const cwd = process.env.INIT_CWD ?? process.cwd();
  const root = git(cwd, ["rev-parse", "--show-toplevel"]).trim();
  let changedFiles = 0;
  let removedComments = 0;
  let unparsedFiles = 0;

  for (const file of filesUnder(root, cwd, paths)) {
    const outcome = await outcomeOf(root, file);

    if (outcome.kind === "unparsed") {
      unparsedFiles += 1;
      process.stderr.write(`${file}: not parsed (${outcome.reason}), left as it is\n`);
    }

    if (outcome.kind !== "stripped" || !outcome.changed) continue;
    changedFiles += 1;
    removedComments += outcome.removed;

    if (check) {
      process.stdout.write(`${file}\n`);
      continue;
    }

    writeFileSync(resolve(root, file), outcome.text);
    process.stdout.write(`${file}: ${outcome.removed} comments removed\n`);
  }

  const verb = check ? "hold comments to strip" : "stripped";
  const unparsed = unparsedFiles > 0 ? `, ${unparsedFiles} not parsed` : "";
  process.stderr.write(`${changedFiles} files ${verb}, ${removedComments} comments${unparsed}\n`);

  if (unparsedFiles > 0) return EXIT.UNPARSED;

  return check && changedFiles > 0 ? EXIT.FOUND : EXIT.CLEAN;
};

process.exitCode = await run(process.argv.slice(2));
