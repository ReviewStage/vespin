import { TIP_CLIP, TIP_CLIP_CDN_PREFIX } from "../../packages/panel/src/tips/tip-clips.ts";
import { tipClipManifestProblems } from "./tip-clip-budget.ts";
import { TIP_RECIPES } from "./tip-recipes.ts";

const problems = tipClipManifestProblems(TIP_RECIPES, TIP_CLIP, TIP_CLIP_CDN_PREFIX);

if (problems.length > 0) {
  process.stderr.write(
    `error: the sidebar tip clips are off:\n${problems.map((problem) => `  ${problem}`).join("\n")}\n`,
  );
  process.exitCode = 1;
}
