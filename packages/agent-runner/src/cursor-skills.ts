import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { INSTALLED_SKILLS } from "./protocol.js";

const PROJECT_SKILLS = [".agents", "skills"] as const;

const GIT_DIR_LINE = /^gitdir: (.+)$/mu;

function excludeFileOf(cwd: string): string | undefined {
  const dotGit = join(cwd, ".git");
  const stat = statSync(dotGit, { throwIfNoEntry: false });

  if (stat === undefined) return undefined;

  if (stat.isDirectory()) return join(dotGit, "info", "exclude");

  const named = GIT_DIR_LINE.exec(readFileSync(dotGit, "utf8"))?.[1];

  if (named === undefined) return undefined;
  const gitDir = resolve(cwd, named.trim());
  const common = join(gitDir, "commondir");
  const shared = existsSync(common) ? resolve(gitDir, readFileSync(common, "utf8").trim()) : gitDir;

  return join(shared, "info", "exclude");
}

function installedIn(skills: string): readonly string[] {
  if (!existsSync(skills)) return [];

  return readdirSync(skills, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

function linkedAt(target: string, link: string): boolean {
  const standing = lstatSync(link, { throwIfNoEntry: false });

  if (standing === undefined) {
    symlinkSync(target, link, "dir");

    return true;
  }

  return standing.isSymbolicLink() && readlinkSync(link) === target;
}

function unlinkedStale(folder: string, skills: string, installed: readonly string[]): string[] {
  const stale = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isSymbolicLink() && !installed.includes(entry.name))
    .map((entry) => entry.name)
    .filter((name) => readlinkSync(join(folder, name)) === join(skills, name));

  for (const name of stale) unlinkSync(join(folder, name));

  return stale;
}

function unexcluded(file: string, patterns: readonly string[]): void {
  if (patterns.length === 0 || !existsSync(file)) return;
  const lines = readFileSync(file, "utf8").split("\n");
  const kept = lines.filter((line) => !patterns.includes(line.trim()));

  if (kept.length < lines.length) writeFileSync(file, kept.join("\n"));
}

function excluded(file: string, patterns: readonly string[]): void {
  const standing = existsSync(file) ? readFileSync(file, "utf8") : "";
  const listed = new Set(standing.split("\n").map((line) => line.trim()));
  const missing = patterns.filter((pattern) => !listed.has(pattern));

  if (missing.length === 0) return;
  mkdirSync(dirname(file), { recursive: true });
  const lead = standing === "" || standing.endsWith("\n") ? "" : "\n";
  appendFileSync(file, `${lead}${missing.join("\n")}\n`);
}

export function linkInstalledSkills(cwd: string, installedSkills: string | undefined): void {
  if (installedSkills === undefined) return;
  const skills = join(installedSkills, INSTALLED_SKILLS.SKILLS);
  const installed = installedIn(skills);
  const folder = join(cwd, ...PROJECT_SKILLS);

  if (installed.length === 0 && !existsSync(folder)) return;
  mkdirSync(folder, { recursive: true });
  const within = relative(realpathSync(cwd), realpathSync(folder));

  if (within.startsWith("..") || isAbsolute(within)) return;

  const stale = unlinkedStale(folder, skills, installed);
  const linked = installed.filter((name) => linkedAt(join(skills, name), join(folder, name)));
  const exclude = excludeFileOf(cwd);

  if (exclude === undefined) return;
  const patternOf = (name: string) => `/${[...within.split(sep), name].join("/")}`;
  unexcluded(exclude, stale.map(patternOf));
  excluded(exclude, linked.map(patternOf));
}
