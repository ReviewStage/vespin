import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Schema } from "effect";

export const SANDBOX_DELETE_GUARD_RULE = "vespin/sandbox-delete-in-one-place";

const PLUGIN_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const NonEmpty = Schema.NonEmptyString;

const SandboxDeletesFileSchema = Schema.Struct({
  helpers: Schema.Array(NonEmpty),
  deleters: Schema.Record(NonEmpty, NonEmpty),
});

const SANDBOX_DELETES_FILE = Schema.decodeUnknownSync(
  Schema.fromJsonString(SandboxDeletesFileSchema),
  { onExcessProperty: "error" },
)(readFileSync(path.join(PLUGIN_DIRECTORY, "sandbox-deletes.json"), "utf8"));

export const DELETE_HELPERS: ReadonlySet<string> = new Set(SANDBOX_DELETES_FILE.helpers);

export const SANDBOX_DELETERS: Readonly<Record<string, string>> = SANDBOX_DELETES_FILE.deleters;

export function isExemptFile(file: string): boolean {
  return (
    Object.keys(SANDBOX_DELETERS).some((entry) =>
      entry.endsWith("/") ? file.startsWith(entry) : file === entry,
    ) ||
    /\.test\.[cm]?[jt]sx?$/u.test(file) ||
    /(?:^|\/)(?:tests|testing)\//u.test(file)
  );
}

export function namesSandboxDelete(text: string): boolean {
  return (
    text.includes("@repo/sandbox") ||
    text.includes("deleteDrive") ||
    [...DELETE_HELPERS].some((helper) => text.includes(helper))
  );
}
