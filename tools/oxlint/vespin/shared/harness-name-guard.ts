import { Schema } from "effect";
import { readPluginFile } from "./repository-path.ts";
import { isTestOrSupportFile } from "./test-guard.ts";

const HARNESS_SETS: ReadonlySet<string> = new Set([
  "RUNNER_HARNESS",
  "AGENT_RUNTIME",
  "CONVERSATION_RUNTIME",
  "SENT_TURN_HARNESS",
]);

const HARNESS_KEYS: ReadonlySet<string> = new Set(["CLAUDE_CODE", "CODEX", "CURSOR", "GEMINI"]);

const HARNESS_VALUES: ReadonlySet<string> = new Set(["claude_code", "codex", "cursor", "gemini"]);

const HOLDS_HARNESS = /(?:harness|runtime)$/iu;

const HARNESS_NAMERS = Object.keys(
  Schema.decodeUnknownSync(
    Schema.fromJsonString(Schema.Record(Schema.NonEmptyString, Schema.NonEmptyString)),
  )(readPluginFile("harness-names.json")),
);

export function mayNameHarness(file: string): boolean {
  return (
    isTestOrSupportFile(file) ||
    HARNESS_NAMERS.some((entry) => (entry.endsWith("/") ? file.startsWith(entry) : file === entry))
  );
}

export function isHarnessMember(set: string, key: string): boolean {
  return HARNESS_SETS.has(set) && HARNESS_KEYS.has(key);
}

export function isHarnessValue(value: string): boolean {
  return HARNESS_VALUES.has(value);
}

export function isHarnessHolder(name: string): boolean {
  return HOLDS_HARNESS.test(name);
}
