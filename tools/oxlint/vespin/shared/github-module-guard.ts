import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Schema } from "effect";

export const GITHUB_MODULE_GUARD_RULE = "vespin/github-through-module";

const PLUGIN_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const NonEmpty = Schema.NonEmptyString;

const GitHubModuleFileSchema = Schema.Struct({
  apiCallers: Schema.Record(NonEmpty, NonEmpty),
  tokenOpeners: Schema.Record(NonEmpty, NonEmpty),
});

const GITHUB_MODULE_FILE = Schema.decodeUnknownSync(Schema.fromJsonString(GitHubModuleFileSchema), {
  onExcessProperty: "error",
})(readFileSync(path.join(PLUGIN_DIRECTORY, "github-through-module.json"), "utf8"));

const GITHUB_API_HOST = "api.github.com";

const GITHUB_API_VERSION_HEADER = "x-github-api-version";

export const OCTOKIT_SCOPE = "@octokit/";

export const TOKEN_OPENER = { NAME: "openGitHubToken", FROM: "provider-key-seal" } as const;

export const MEMBER_TOKENS_FILE = "packages/service/src/github/github-token.ts";

export const MEMBER_TOKENS_SUBPATH = "@repo/service/github/github-token";

function isListed(list: Readonly<Record<string, string>>, file: string): boolean {
  return Object.keys(list).some((entry) =>
    entry.endsWith("/") ? file.startsWith(entry) : file === entry,
  );
}

function isTestFile(file: string): boolean {
  return /\.test\.[cm]?[jt]sx?$/u.test(file) || /(?:^|\/)(?:tests|testing)\//u.test(file);
}

export function mayCallApi(file: string): boolean {
  return isListed(GITHUB_MODULE_FILE.apiCallers, file) || isTestFile(file);
}

export function mayOpenToken(file: string): boolean {
  return isListed(GITHUB_MODULE_FILE.tokenOpeners, file) || isTestFile(file);
}

function hostWordsOf(text: string): ReadonlySet<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9.-]+/u)
      .map((word) => word.replace(/\.+$/u, "")),
  );
}

export function apiNameIn(text: string): string | undefined {
  const words = hostWordsOf(text);
  return [GITHUB_API_HOST, GITHUB_API_VERSION_HEADER].find((name) => words.has(name));
}

export function namesGitHubBypass(text: string): boolean {
  return (
    apiNameIn(text) !== undefined ||
    text.includes(OCTOKIT_SCOPE) ||
    text.includes(TOKEN_OPENER.NAME) ||
    text.includes("github-token")
  );
}
