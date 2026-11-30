import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Schema } from "effect";

import { guardSuppressionLines } from "./press-guard.ts";

/**
 * cycle-guard.ts -- which import cycles may stand: oxlint's `import/no-cycle`
 * fails a new one, and the cycles from before it landed are each silenced on
 * their import by one `oxlint-disable-next-line import/no-cycle` directive
 * that `cycle-baseline.json` names by file and specifier. The suppression
 * check refuses any other directive that would silence the rule, so a new
 * cycle can only land by adding a row to the baseline, in review. It only
 * shrinks: a directive whose cycle is gone is an unused directive, which the
 * lint fails, and a row whose directive is gone fails here until it goes too.
 */
export const CYCLE_GUARD_RULE = "import/no-cycle";

/** The oxlint plugin that carries the rule, which the configuration must enable. */
export const CYCLE_GUARD_PLUGIN = "import";

const PLUGIN_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Each file's imports that may close a cycle, by path from the repository's root. */
export type CycleBaseline = Readonly<Record<string, readonly string[]>>;

const CycleBaselineSchema = Schema.Record(
  Schema.NonEmptyString,
  Schema.Array(Schema.NonEmptyString),
);

/** The import cycles that stood when the rule landed. */
export const CYCLE_BASELINE: CycleBaseline = Schema.decodeUnknownSync(
  Schema.fromJsonString(CycleBaselineSchema),
)(readFileSync(path.join(PLUGIN_DIRECTORY, "cycle-baseline.json"), "utf8"));

/** The one directive the baseline allows, alone on its line, with or without a reason. */
const BASELINED_DIRECTIVE = /^\s*\/\/\s*oxlint-disable-next-line\s+import\/no-cycle(?:\s+--.*)?$/u;

/** The specifier an import or re-export line names after `from`, or a bare import's. */
const IMPORTED_SPECIFIER = /(?:\bfrom\s*|^\s*import\s*)["']([^"']+)["']/u;

/**
 * Each way `text`, the file at repository path `file`, breaks the baseline:
 * a directive silencing the rule that is not the baselined one over an
 * import the baseline lists for the file, and a listed import no directive
 * silences, whose row must go.
 */
export function cycleSuppressionProblems(
  file: string,
  text: string,
  baseline: CycleBaseline,
): readonly string[] {
  const lines = text.split("\n");
  const allowed = baseline[file] ?? [];
  const silenced = new Set<string>();
  const problems: string[] = [];
  for (const line of guardSuppressionLines(text, CYCLE_GUARD_RULE)) {
    const specifier = lines[line]?.match(IMPORTED_SPECIFIER)?.[1];
    const baselined =
      BASELINED_DIRECTIVE.test(lines[line - 1] ?? "") &&
      specifier !== undefined &&
      allowed.includes(specifier);
    if (baselined) silenced.add(specifier);
    else problems.push(`${file}:${line}: a disable directive silences ${CYCLE_GUARD_RULE}`);
  }
  for (const specifier of allowed) {
    if (silenced.has(specifier)) continue;
    problems.push(
      `cycle-baseline.json: ${file} no longer silences its import of "${specifier}"; delete the row`,
    );
  }
  return problems;
}
