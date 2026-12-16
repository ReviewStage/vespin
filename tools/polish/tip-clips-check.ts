import path from "node:path";
import { REPOSITORY_ROOT } from "./see-fixture.ts";
import { TIP_CLIPS_DIR, tipClipProblems } from "./tip-clip-budget.ts";
import { TIP_RECIPES } from "./tip-recipes.ts";

const problems = tipClipProblems(TIP_RECIPES, TIP_CLIPS_DIR);

if (problems.length > 0) {
  process.stderr.write(
    `error: the tip clips in ${path.relative(REPOSITORY_ROOT, TIP_CLIPS_DIR)} are off:\n${problems.map((problem) => `  ${problem}`).join("\n")}\n`,
  );
  process.exitCode = 1;
}
