// knip.mjs -- fail on unused code knip finds that `knip-baseline.json` does not already list.

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE_FILE = path.join(REPOSITORY_ROOT, "knip-baseline.json");
const PRUNE_FLAG = "--prune";

/** knip exits 0 with nothing found and 1 with findings; anything else is a run that failed. */
const KNIP_FOUND_NOTHING = 0;
const KNIP_FOUND_ISSUES = 1;
const KNIP_OUTPUT_BYTES = 64 * 1024 * 1024;

/** A report row's array that is metadata, not an issue type: its CODEOWNERS owners, where the repository has any. */
const ROW_METADATA = new Set(["owners"]);

function runKnip() {
  const knip = spawnSync(
    "pnpm",
    ["--silent", "exec", "knip", "--no-config-hints", "--reporter", "json"],
    {
      cwd: REPOSITORY_ROOT,
      encoding: "utf8",
      maxBuffer: KNIP_OUTPUT_BYTES,
    },
  );

  if (knip.status !== KNIP_FOUND_NOTHING && knip.status !== KNIP_FOUND_ISSUES) {
    process.stderr.write(knip.stdout ?? "");
    process.stderr.write(knip.stderr ?? "");
    throw new Error(`knip failed to run (exit ${knip.status ?? knip.signal})`);
  }

  return JSON.parse(knip.stdout).issues;
}

/** knip's findings as `{ [issue type]: { [file]: [name, ...] } }`, sorted so the file diffs cleanly. */
function findingsOf(issues) {
  const findings = {};

  for (const issue of issues) {
    for (const [type, items] of Object.entries(issue)) {
      if (ROW_METADATA.has(type) || !Array.isArray(items) || items.length === 0) continue;
      findings[type] ??= {};
      findings[type][issue.file] = items.map((item) => item.name);
    }
  }

  return sorted(findings);
}

function sorted(findings) {
  const out = {};

  for (const type of Object.keys(findings).sort()) {
    out[type] = {};

    for (const file of Object.keys(findings[type]).sort()) {
      out[type][file] = [...new Set(findings[type][file])].sort();
    }
  }

  return out;
}

/** Every `[type, file, name]` in `findings` that `other` does not list. */
function missingFrom(findings, other) {
  const missing = [];

  for (const [type, files] of Object.entries(findings)) {
    for (const [file, names] of Object.entries(files)) {
      const listed = new Set(other[type]?.[file] ?? []);

      for (const name of names) {
        if (!listed.has(name)) missing.push([type, file, name]);
      }
    }
  }

  return missing;
}

/** `baseline` without the entries `findings` no longer holds. */
function pruned(baseline, findings) {
  const out = {};

  for (const [type, files] of Object.entries(baseline)) {
    for (const [file, names] of Object.entries(files)) {
      const reported = new Set(findings[type]?.[file] ?? []);
      const kept = names.filter((name) => reported.has(name));

      if (kept.length === 0) continue;
      out[type] ??= {};
      out[type][file] = kept;
    }
  }

  return sorted(out);
}

function lines(entries) {
  return entries.map(([type, file, name]) => `  ${file}  ${name}  (${type})\n`).join("");
}

/**
 * Note that the baseline is a ratchet: code knip already reported unused when
 * it was written is listed there and blocks no one, and anything else it
 * reports fails the check. It only shrinks: `--prune` takes out the entries
 * knip no longer reports, which until then only print a note, never a
 * failure, so a PR that fixes a finding never breaks another in the merge
 * queue. A false positive is never added here: knip.json's
 * `entry`, `ignore`, and `ignoreDependencies` are where knip is told about it.
 */
function main() {
  const prune = process.argv.slice(2).includes(PRUNE_FLAG);
  const baseline = JSON.parse(readFileSync(BASELINE_FILE, "utf8"));
  const findings = findingsOf(runKnip());
  const added = missingFrom(findings, baseline);
  const fixed = missingFrom(baseline, findings);

  if (prune) {
    writeFileSync(BASELINE_FILE, JSON.stringify(pruned(baseline, findings)));
    // Note that biome formats the file as lint checks it, so a prune never fails lint.
    spawnSync("pnpm", ["--silent", "exec", "biome", "format", "--write", BASELINE_FILE], {
      cwd: REPOSITORY_ROOT,
      stdio: "inherit",
    });
    process.stdout.write(`Took ${fixed.length} fixed finding(s) out of knip-baseline.json.\n`);
  }

  if (added.length > 0) {
    process.stderr.write(
      `knip found unused code that knip-baseline.json does not list:\n${lines(added)}` +
        "Delete it, or stop exporting what only its own file uses. If knip is wrong, tell it so in " +
        "knip.json (an `entry`, `ignore`, or `ignoreDependencies`); never add it to the baseline.\n",
    );
    process.exitCode = 1;
  }

  if (!prune && fixed.length > 0) {
    process.stdout.write(
      `Note: knip no longer reports these, which knip-baseline.json still lists:\n${lines(fixed)}` +
        "Run `pnpm knip --prune` and commit knip-baseline.json to take them out.\n",
    );
  }
}

main();
