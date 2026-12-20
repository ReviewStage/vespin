import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { put } from "@vercel/blob";

const TOKEN_ENV = "PUBLIC_ASSETS_READ_WRITE_TOKEN";
const HASH_LENGTH = 12;
const CACHE_CONTROL_MAX_AGE_SECONDS = 31_536_000;
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const USAGE =
  "Usage: pnpm assets:upload --prefix <path> <file> [file...]\n" +
  "Example: pnpm assets:upload --prefix changelog/0.66.0 ./out/the-call-tab.png\n";

interface ParsedArguments {
  readonly prefix: string;
  readonly files: readonly string[];
}

function normalizePrefix(raw: string): string {
  const trimmed = raw.trim().replace(/^\/+|\/+$/gu, "");

  if (trimmed === "") {
    throw new Error("--prefix must not be empty");
  }

  const segments = trimmed.split("/");

  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new Error(`Invalid --prefix "${raw}": path segments must be plain names`);
  }

  return trimmed;
}

function parseArguments(argv: readonly string[]): ParsedArguments | undefined {
  let rawPrefix: string | undefined;
  const files: string[] = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === undefined) continue;

    if (arg === "--help" || arg === "-h") {
      return undefined;
    }

    if (arg === "--prefix") {
      const value = argv[index + 1];

      if (value === undefined || value.startsWith("-")) {
        throw new Error("--prefix requires a value");
      }

      rawPrefix = value;
      index += 1;
      continue;
    }

    if (arg.startsWith("--prefix=")) {
      rawPrefix = arg.slice("--prefix=".length);
      continue;
    }

    if (arg === "--") {
      files.push(...argv.slice(index + 1));
      break;
    }

    if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    }

    files.push(arg);
  }

  if (rawPrefix === undefined) {
    throw new Error("Missing required option: --prefix <path>");
  }

  if (files.length === 0) {
    throw new Error("Provide at least one local file path to upload");
  }

  return { prefix: normalizePrefix(rawPrefix), files };
}

function loadToken(): string {
  const existing = process.env[TOKEN_ENV]?.trim();

  if (existing) return existing;

  for (const candidate of [
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(REPO_ROOT, ".env.local"),
  ]) {
    try {
      process.loadEnvFile(candidate);
    } catch {}

    const loaded = process.env[TOKEN_ENV]?.trim();

    if (loaded) return loaded;
  }

  throw new Error(
    `Missing ${TOKEN_ENV}. Run \`vercel env pull --environment=development\` (or set ${TOKEN_ENV} in your environment) and try again.`,
  );
}

function contentHash(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, HASH_LENGTH);
}

function blobPathname(prefix: string, filePath: string, hash: string): string {
  const parsed = path.parse(filePath);
  const ext = parsed.ext.toLowerCase();

  return `${prefix}/${parsed.name}.${hash}${ext}`;
}

function defaultAltText(filePath: string): string {
  return path.parse(filePath).name.replace(/[-_]+/gu, " ").trim();
}

async function uploadFile(prefix: string, filePath: string, token: string): Promise<void> {
  const info = await stat(filePath).catch(() => undefined);

  if (info === undefined || !info.isFile()) {
    throw new Error(`Not a readable file: ${filePath}`);
  }

  const bytes = await readFile(filePath);
  const pathname = blobPathname(prefix, filePath, contentHash(bytes));

  const blob = await put(pathname, bytes, {
    access: "public",
    addRandomSuffix: false,
    cacheControlMaxAge: CACHE_CONTROL_MAX_AGE_SECONDS,
    allowOverwrite: true,
    token,
  });

  const alt = defaultAltText(filePath);
  process.stdout.write(`${blob.url}\n![${alt}](${blob.url})\n`);
}

async function main(): Promise<void> {
  const parsed = parseArguments(process.argv.slice(2));

  if (parsed === undefined) {
    process.stdout.write(USAGE);

    return;
  }

  const token = loadToken();

  for (const filePath of parsed.files) {
    await uploadFile(parsed.prefix, filePath, token);
  }
}

async function run(): Promise<void> {
  try {
    await main();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`error: ${message}\n`);

    if (
      message.startsWith("Missing required option:") ||
      message.startsWith("Provide at least one") ||
      message.startsWith("Unknown option:") ||
      message.startsWith("--prefix") ||
      message.startsWith("Invalid --prefix")
    ) {
      process.stderr.write(USAGE);
    }

    process.exitCode = 1;
  }
}

void run();
