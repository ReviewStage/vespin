import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkMigrations } from "./check.ts";

const ROOT = join(import.meta.dirname, "../../..");
const MIGRATIONS = "packages/database/migrations";

const baseline: readonly string[] = JSON.parse(
  readFileSync(join(import.meta.dirname, "../baseline.json"), "utf8"),
);

const findings = checkMigrations(join(ROOT, MIGRATIONS), baseline);

for (const { folder, line, rule, message } of findings) {
  process.stderr.write(`${MIGRATIONS}/${folder}/migration.sql:${line}: ${rule}: ${message}\n`);
}

if (findings.length > 0) {
  process.stderr.write(
    "error: the migrations above are unsafe to run while the app serves, or break a naming rule in docs/STYLE.md; fix each, or put `-- vespin:migration-safety allow <rule> <reason>` above its statement (packages/database/README.md)\n",
  );
  process.exitCode = 1;
}
