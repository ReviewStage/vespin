import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Option, Predicate, Schema } from "effect";

export const SHARE_BUNDLE_DECISION = {
  NEEDED: "needed",
  SKIP: "skip",
} as const;

type ShareBundleDecision = (typeof SHARE_BUNDLE_DECISION)[keyof typeof SHARE_BUNDLE_DECISION];

interface ShareBundleResult {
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

const CLI_MODE = {
  DECIDE: "decide",
  PRINT_FINGERPRINT: "print-fingerprint",
} as const;

const FINGERPRINT_FORMAT_PREFIX = "vespin-share-bundle-v1\0";
const WORKSPACE_SCOPE = "@repo/";
const SHARE_ENTRY_RELATIVE = "apps/mobile/share.ts";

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

const ALWAYS_INPUT_EXACT_PATHS: readonly string[] = [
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
];

const ALWAYS_INPUT_DIRECTORIES: readonly string[] = [
  "apps/mobile/src/share",
  "apps/mobile/share-extension",
  "apps/mobile/modules/share-extension",
  "apps/mobile/assets",
  "patches",
];

const IGNORED_ENTRIES = new Set(["node_modules", ".DS_Store"]);

interface WorkspacePackage {
  readonly directory: string;
  readonly manifestPath: string;
  readonly exports: ExportsTable | undefined;
}

type CliArgs =
  | {
      readonly mode: typeof CLI_MODE.PRINT_FINGERPRINT;
      readonly repositoryRoot: string;
    }
  | {
      readonly mode: typeof CLI_MODE.DECIDE;
      readonly fingerprintFile: string;
      readonly repositoryRoot: string;
    };

type ShareInputsRead =
  | { readonly ok: true; readonly files: ReadonlySet<string> }
  | { readonly ok: false; readonly reason: string };

type ShareFingerprintRead =
  | { readonly ok: true; readonly fingerprint: string }
  | { readonly ok: false; readonly reason: string };

function toPosixPath(filePath: string): string {
  return sep === "/" ? filePath : filePath.split(sep).join("/");
}

function isFile(filePath: string): boolean {
  return existsSync(filePath) && statSync(filePath).isFile();
}

function isDirectory(filePath: string): boolean {
  return existsSync(filePath) && statSync(filePath).isDirectory();
}

function collectDirectoryFiles(directory: string, out: Set<string>): void {
  if (!isDirectory(directory)) return;

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (IGNORED_ENTRIES.has(entry.name)) continue;

    const fullPath = join(directory, entry.name);

    if (entry.isDirectory()) {
      collectDirectoryFiles(fullPath, out);
    } else if (entry.isFile()) {
      out.add(fullPath);
    }
  }
}

function readWorkspacePackages(repositoryRoot: string): ReadonlyMap<string, WorkspacePackage> {
  const packages = new Map<string, WorkspacePackage>();
  const packagesRoot = join(repositoryRoot, "packages");

  if (!isDirectory(packagesRoot)) return packages;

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
  const extraFiles = new Set<string>();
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

        extraFiles.add(workspacePackage.manifestPath);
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

  for (const relativePath of ALWAYS_INPUT_EXACT_PATHS) {
    const fullPath = join(repositoryRoot, relativePath);

    if (isFile(fullPath)) extraFiles.add(fullPath);
  }

  for (const relativeDirectory of ALWAYS_INPUT_DIRECTORIES) {
    collectDirectoryFiles(join(repositoryRoot, relativeDirectory), extraFiles);
  }

  const files = new Set<string>();

  for (const filePath of visited) {
    files.add(toPosixPath(relative(repositoryRoot, filePath)));
  }

  for (const filePath of extraFiles) {
    files.add(toPosixPath(relative(repositoryRoot, filePath)));
  }

  return { ok: true, files };
}

export function computeShareBundleFingerprint(repositoryRoot: string): ShareFingerprintRead {
  const inputs = collectShareBundleInputs(repositoryRoot);

  if (!inputs.ok) return inputs;

  const sortedPaths = [...inputs.files].sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );

  const hash = createHash("sha256");
  hash.update(FINGERPRINT_FORMAT_PREFIX);

  for (const relativePath of sortedPaths) {
    hash.update(`${relativePath}\0`);
    hash.update(readFileSync(join(repositoryRoot, relativePath)));
    hash.update("\0");
  }

  return { ok: true, fingerprint: hash.digest("hex") };
}

export function decideShareBundle(
  repositoryRoot: string,
  baseFingerprintPath: string,
): ShareBundleResult {
  if (!isFile(baseFingerprintPath)) {
    return {
      decision: SHARE_BUNDLE_DECISION.NEEDED,
      reason: "base app has no share-input fingerprint",
    };
  }

  const baseFingerprint = readFileSync(baseFingerprintPath, "utf8").trim();

  if (baseFingerprint === "") {
    return {
      decision: SHARE_BUNDLE_DECISION.NEEDED,
      reason: "base app share-input fingerprint is empty",
    };
  }

  const current = computeShareBundleFingerprint(repositoryRoot);

  if (!current.ok) {
    return {
      decision: SHARE_BUNDLE_DECISION.NEEDED,
      reason: current.reason,
    };
  }

  if (current.fingerprint === baseFingerprint) {
    return {
      decision: SHARE_BUNDLE_DECISION.SKIP,
      reason: "share-extension inputs match base app",
    };
  }

  return {
    decision: SHARE_BUNDLE_DECISION.NEEDED,
    reason: "share-extension inputs changed since base app",
  };
}

function parseCliArgs(argv: readonly string[]): CliArgs {
  let repositoryRoot = join(import.meta.dirname, "..", "..", "..");
  let fingerprintFile: string | undefined;
  let printFingerprint = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--print-fingerprint") {
      printFingerprint = true;
    } else if (arg === "--fingerprint-file" && argv[index + 1] !== undefined) {
      fingerprintFile = argv[index + 1];
      index += 1;
    } else if (arg === "--repo" && argv[index + 1] !== undefined) {
      repositoryRoot = argv[index + 1] ?? repositoryRoot;
      index += 1;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }

  if (printFingerprint) {
    return { mode: CLI_MODE.PRINT_FINGERPRINT, repositoryRoot };
  }

  if (fingerprintFile === undefined) {
    throw new Error("missing --fingerprint-file or --print-fingerprint");
  }

  return { mode: CLI_MODE.DECIDE, fingerprintFile, repositoryRoot };
}

function main(): void {
  const args = parseCliArgs(process.argv.slice(2));

  if (args.mode === CLI_MODE.PRINT_FINGERPRINT) {
    const computed = computeShareBundleFingerprint(args.repositoryRoot);

    if (!computed.ok) {
      process.stderr.write(`share-bundle: fingerprint unavailable (${computed.reason})\n`);
      process.exitCode = 1;

      return;
    }

    process.stdout.write(`${computed.fingerprint}\n`);

    return;
  }

  const result = decideShareBundle(args.repositoryRoot, args.fingerprintFile);

  process.stderr.write(`share-bundle: ${result.decision} (${result.reason})\n`);
  process.stdout.write(`${result.decision}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (cause: unknown) {
    const message = cause instanceof Error ? cause.message : String(cause);

    if (process.argv.includes("--print-fingerprint")) {
      process.stderr.write(`share-bundle: fingerprint unavailable (${message})\n`);
      process.exitCode = 1;
    } else {
      process.stderr.write(`share-bundle: needed (${message})\n`);
      process.stdout.write(`${SHARE_BUNDLE_DECISION.NEEDED}\n`);
    }
  }
}
