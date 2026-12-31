import { agentPinsGuard } from "./guards/agent-pins.ts";
import { antiSlopListsGuard } from "./guards/anti-slop-lists.ts";
import { baselinesShrinkGuard } from "./guards/baselines-shrink.ts";
import { browserDoorsGuard } from "./guards/browser-doors.ts";
import { budgetsGuard } from "./guards/budgets.ts";
import { catalogExamplesGuard } from "./guards/catalog-examples.ts";
import { flowArgumentsGuard } from "./guards/flow-arguments.ts";
import type { RepositoryGuard } from "./guards/guard.ts";
import { hookDepsBaselineShrinksGuard } from "./guards/hook-deps-baseline-shrinks.ts";
import { hostDataBaselinesShrinkGuard } from "./guards/host-data-baselines-shrink.ts";
import { importCyclesGuard } from "./guards/import-cycles.ts";
import { launchBundleGuard } from "./guards/launch-bundle.ts";
import { overlayBaselineShrinksGuard } from "./guards/overlay-baseline-shrinks.ts";
import { packageLayersGuard } from "./guards/package-layers.ts";
import { probeFixturesGuard } from "./guards/probe-fixtures.ts";
import { standardRunnersGuard } from "./guards/standard-runners.ts";
import { webPagesGuard } from "./guards/web-pages.ts";
import { REPOSITORY_ROOT } from "./shared/repository-path.ts";

const GUARDS: Readonly<Record<string, RepositoryGuard>> = {
  "agent-pins": agentPinsGuard,
  "anti-slop-lists": antiSlopListsGuard,
  "baselines-shrink": baselinesShrinkGuard,
  "browser-doors": browserDoorsGuard,
  budgets: budgetsGuard,
  "catalog-examples": catalogExamplesGuard,
  "flow-arguments": flowArgumentsGuard,
  "hook-deps-baseline-shrinks": hookDepsBaselineShrinksGuard,
  "host-data-baselines-shrink": hostDataBaselinesShrinkGuard,
  "import-cycles": importCyclesGuard,
  "launch-bundle": launchBundleGuard,
  "overlay-baseline-shrinks": overlayBaselineShrinksGuard,
  "package-layers": packageLayersGuard,
  "probe-fixtures": probeFixturesGuard,
  "standard-runners": standardRunnersGuard,
  "web-pages": webPagesGuard,
};

for (const [name, guard] of Object.entries(GUARDS)) {
  const problems = await guard.problems(REPOSITORY_ROOT);
  if (problems.length === 0) continue;
  process.stderr.write(
    `error: ${name}: ${guard.holds}:\n${problems.map((problem) => `  ${problem}`).join("\n")}\n`,
  );
  process.exitCode = 1;
}
