import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Option, Predicate, Schema } from "effect";

export const SHARE_BUNDLE_DECISION = {
  NEEDED: "needed",
  SKIP: "skip",
} as const;

export type ShareBundleDecision =
  (typeof SHARE_BUNDLE_DECISION)[keyof typeof SHARE_BUNDLE_DECISION];

export interface ShareBundleResult {
  readonly decision: ShareBundleDecision;
  readonly reason: string;
}

const ExportConditionSchema = Schema.Struct({
  "react-native": Schema.optional(Schema.String),
  import: Schema.optional(Schema.String),
  default: Schema.optional(Schema.String),
});

const ExportEntrySchema = Schema.Union([Schema.String, ExportConditionSchema]);

const ExportsTableSchema = Schema.Union([
  Schema.String,
  Schema.Record(Schema.String, ExportEntrySchema),
]);

const PackageManifestSchema = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    exports: Schema.optional(ExportsTableSchema),
  }),
);

type ExportsTable = typeof ExportsTableSchema.Type;

const WORKSPACE_SCOPE = "@repo/";
const SHARE_ENTRY_RELATIVE = "apps/mobile/share.ts";
const DEFAULT_BASE_REF = "origin/main";

const SOURCE_EXTENSIONS = [
  ".ts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  "/index.ts",
  "/index.tsx",
  "/index.js",
] as const;

const PARSEABLE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs"]);

const ALWAYS_REBUILD_EXACT_PATHS: ReadonlySet<string> = new Set([
  SHARE_ENTRY_RELATIVE,
  "apps/mobile/metro.config.js",
  "apps/mobile/babel.config.js",
  "apps/mobile/package.json",
  "apps/mobile/tsconfig.json",
  "apps/mobile/app.config.ts",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "tsconfig.base.json",
]);

const ALWAYS_REBUILD_PREFIXES: readonly string[] = [
  "apps/mobile/src/share/",
  "apps/mobile/share-extension/",
  "apps/mobile/modules/share-extension/",
  "apps/mobile/assets/",
  "patches/",
];

interface WorkspacePackage {
  readonly directory: string;
  readonly manifestPath: string;
  readonly exports: ExportsTable | undefined;
}

interface CliArgs {
  readonly baseRef: string;
  readonly repositoryRoot: string;
}

type ShareInputsRead =
  | { readonly ok: true; readonly files: ReadonlySet<string> }
  | { readonly ok: false; readonly reason: string };

type ChangedFilesRead =
  | { readonly ok: true; readonly files: readonly string[] }
  | { readonly ok: false; readonly reason: string };

function toPosixPath(filePath: string): string {
  return sep === "/" ? filePath : filePath.split(sep).join("/");
}

function isFile(filePath: string): boolean {
  return existsSync(filePath) && statSync(filePath).isFile();
}

function readWorkspacePackages(repositoryRoot: string): ReadonlyMap<string, WorkspacePackage> {
  const packages = new Map<string, WorkspacePackage>();
  const packagesRoot = join(repositoryRoot, "packages");

  if (!existsSync(packagesRoot)) return packages;

  for (const folder of readdirSync(packagesRoot)) {
    const directory = join(packagesRoot, folder);
    const manifestPath = join(directory, "package.json");

    if (!isFile(manifestPath)) continue;

    const decoded = Schema.decodeUnknownOption(PackageManifestSchema)(
      readFileSync(manifestPath, "utf8"),
    );

    if (Option.isSome(decoded)) {
      packages.set(decoded.value.name, {
        directory,
        manifestPath,
        exports: decoded.value.exports,
      });
    }
  }

  return packages;
}

function exportTarget(exportsTable: ExportsTable | undefined, subpath: string): string | undefined {
  if (exportsTable === undefined) return undefined;

  if (Predicate.isString(exportsTable)) {
    return subpath === "." ? exportsTable : undefined;
  }

  const entry = exportsTable[subpath];

  if (entry === undefined) return undefined;

  if (Predicate.isString(entry)) return entry;

  return entry["react-native"] ?? entry.import ?? entry.default;
}

function resolveSourceFile(directory: string, target: string): string | undefined {
  const direct = join(directory, target);

  if (isFile(direct)) return direct;

  const stem = target.replace(/\.(?:js|ts|tsx|mjs|cjs)$/u, "");

  for (const extension of SOURCE_EXTENSIONS) {
    const candidate = join(directory, `${stem}${extension}`);

    if (isFile(candidate)) return candidate;
  }

  return undefined;
}

function extractModuleSpecifiers(source: string): readonly string[] {
  const specifiers: string[] = [];

  const pattern =
    /\b(?:from|import)\s+["']([^"']+)["']|\b(?:require|import)\s*\(\s*["']([^"']+)["']\s*\)/gu;

  for (const match of source.matchAll(pattern)) {
    const specifier = match[1] ?? match[2];

    if (specifier !== undefined) specifiers.push(specifier);
  }

  return specifiers;
}

function isParseableSource(filePath: string): boolean {
  for (const extension of PARSEABLE_EXTENSIONS) {
    if (filePath.endsWith(extension)) return true;
  }

  return false;
}

export function collectShareBundleInputs(repositoryRoot: string): ShareInputsRead {
  const entryPath = join(repositoryRoot, SHARE_ENTRY_RELATIVE);

  if (!isFile(entryPath)) {
    return { ok: false, reason: `entry ${SHARE_ENTRY_RELATIVE} not found` };
  }

  const workspacePackages = readWorkspacePackages(repositoryRoot);
  const visited = new Set<string>();
  const extraManifests = new Set<string>();
  const queue: string[] = [entryPath];

  while (queue.length > 0) {
    const current = queue.shift();

    if (current === undefined || visited.has(current)) continue;
    visited.add(current);

    if (!isParseableSource(current)) continue;

    const source = readFileSync(current, "utf8");

    for (const specifier of extractModuleSpecifiers(source)) {
      if (specifier.startsWith(".")) {
        const resolved = resolveSourceFile(dirname(current), specifier);

        if (resolved !== undefined && !visited.has(resolved)) {
          queue.push(resolved);
        }

        continue;
      }

      if (specifier.startsWith(WORKSPACE_SCOPE)) {
        const slash = specifier.indexOf("/", WORKSPACE_SCOPE.length);
        const packageName = slash === -1 ? specifier : specifier.slice(0, slash);
        const subpath = slash === -1 ? "." : `.${specifier.slice(slash)}`;
        const workspacePackage = workspacePackages.get(packageName);

        if (workspacePackage === undefined) {
          return {
            ok: false,
            reason: `unknown workspace package ${packageName} imported by ${toPosixPath(relative(repositoryRoot, current))}`,
          };
        }

        extraManifests.add(workspacePackage.manifestPath);
        const target = exportTarget(workspacePackage.exports, subpath);

        const resolved =
          target === undefined ? undefined : resolveSourceFile(workspacePackage.directory, target);

        if (resolved === undefined) {
          return {
            ok: false,
            reason: `unresolved workspace import ${specifier} from ${toPosixPath(relative(repositoryRoot, current))}`,
          };
        }

        if (!visited.has(resolved)) queue.push(resolved);
      }
    }
  }

  const files = new Set<string>();

  for (const filePath of visited) {
    files.add(toPosixPath(relative(repositoryRoot, filePath)));
  }

  for (const manifestPath of extraManifests) {
    files.add(toPosixPath(relative(repositoryRoot, manifestPath)));
  }

  return { ok: true, files };
}

function matchesAlwaysRebuild(changedPath: string): boolean {
  if (ALWAYS_REBUILD_EXACT_PATHS.has(changedPath)) return true;

  for (const prefix of ALWAYS_REBUILD_PREFIXES) {
    if (changedPath.startsWith(prefix)) return true;
  }

  return false;
}

export function decideShareBundle(
  repositoryRoot: string,
  changedFiles: readonly string[],
): ShareBundleResult {
  const normalized = changedFiles.map(toPosixPath);

  for (const changed of normalized) {
    if (matchesAlwaysRebuild(changed)) {
      return {
        decision: SHARE_BUNDLE_DECISION.NEEDED,
        reason: `changed ${changed}`,
      };
    }
  }

  const inputs = collectShareBundleInputs(repositoryRoot);

  if (!inputs.ok) {
    return {
      decision: SHARE_BUNDLE_DECISION.NEEDED,
      reason: inputs.reason,
    };
  }

  for (const changed of normalized) {
    if (inputs.files.has(changed)) {
      return {
        decision: SHARE_BUNDLE_DECISION.NEEDED,
        reason: `changed ${changed}`,
      };
    }
  }

  return {
    decision: SHARE_BUNDLE_DECISION.SKIP,
    reason: "no share-extension inputs changed",
  };
}

function runGit(repositoryRoot: string, args: readonly string[]): string {
  return execFileSync("git", args, {
    cwd: repositoryRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function changedFilesAgainstBase(repositoryRoot: string, baseRef: string): ChangedFilesRead {
  try {
    const baseCommit = runGit(repositoryRoot, [
      "rev-parse",
      "--verify",
      "--quiet",
      `${baseRef}^{commit}`,
    ]).trim();

    const headCommit = runGit(repositoryRoot, ["rev-parse", "--verify", "--quiet", "HEAD"]).trim();
    const mergeBase = runGit(repositoryRoot, ["merge-base", baseRef, "HEAD"]).trim();

    if (mergeBase === "") {
      return { ok: false, reason: `git merge-base against ${baseRef} unavailable` };
    }

    const diffOutput = runGit(repositoryRoot, ["diff", "--name-only", mergeBase]);
    const untrackedOutput = runGit(repositoryRoot, ["ls-files", "--others", "--exclude-standard"]);

    const files = new Set<string>();

    for (const line of `${diffOutput}\n${untrackedOutput}`.split(/\r?\n/u)) {
      const trimmed = line.trim();

      if (trimmed !== "") files.add(trimmed);
    }

    if (headCommit === baseCommit && files.size === 0) {
      return {
        ok: false,
        reason: `HEAD matches ${baseRef} with no local changes`,
      };
    }

    return { ok: true, files: [...files] };
  } catch {
    return { ok: false, reason: `git comparison against ${baseRef} unavailable` };
  }
}

function parseCliArgs(argv: readonly string[]): CliArgs {
  let baseRef = DEFAULT_BASE_REF;
  let repositoryRoot = join(import.meta.dirname, "..", "..", "..");

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--base" && argv[index + 1] !== undefined) {
      baseRef = argv[index + 1] ?? DEFAULT_BASE_REF;
      index += 1;
    } else if (arg === "--repo" && argv[index + 1] !== undefined) {
      repositoryRoot = argv[index + 1] ?? repositoryRoot;
      index += 1;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }

  return { baseRef, repositoryRoot };
}

function main(): void {
  const { baseRef, repositoryRoot } = parseCliArgs(process.argv.slice(2));
  const changed = changedFilesAgainstBase(repositoryRoot, baseRef);

  const result: ShareBundleResult = changed.ok
    ? decideShareBundle(repositoryRoot, changed.files)
    : { decision: SHARE_BUNDLE_DECISION.NEEDED, reason: changed.reason };

  process.stderr.write(`share-bundle: ${result.decision} (${result.reason})\n`);
  process.stdout.write(`${result.decision}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (cause: unknown) {
    const message = cause instanceof Error ? cause.message : String(cause);
    process.stderr.write(`share-bundle: needed (${message})\n`);
    process.stdout.write(`${SHARE_BUNDLE_DECISION.NEEDED}\n`);
  }
}
