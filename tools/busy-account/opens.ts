import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FEWEST_ROUNDS, type OpenMark, openReport } from "./open-report.js";

function main(): void {
  const [directory, named] = process.argv.slice(2);
  const rounds = Number(named);

  if (directory === undefined || !Number.isInteger(rounds) || rounds < FEWEST_ROUNDS) {
    process.stderr.write("usage: opens.ts <lane directory> <rounds, 2 or more>\n");
    process.exit(2);
  }

  // SAFETY: the file is the app's own, written as this shape by the build the lane ran (`rig-opens.ts`).
  const marks = JSON.parse(readFileSync(join(directory, "opens.json"), "utf8")) as OpenMark[];
  const { kinds, missed, table } = openReport(marks, rounds);

  writeFileSync(
    join(directory, "navigation.json"),
    `${JSON.stringify({ kinds, missed }, null, 2)}\n`,
  );
  writeFileSync(join(directory, "navigation.md"), table);
  process.stdout.write(table);
  process.exit(missed.length === 0 ? 0 : 1);
}

main();
