import path from "node:path";
import { fileURLToPath } from "node:url";
import { RUN_PROFILE, type RunProfile } from "../../packages/host/src/app-state.ts";
import {
  FIXTURE_STAGE,
  FIXTURE_STAGES,
  type FixtureStage,
  fixtureStageApplies,
  fixtureStageNamed,
} from "../../packages/host/src/fixture-stage.ts";
import {
  LIVED_IN_SCENARIO,
  type LivedInScenarioName,
  livedInScenarioNamed,
} from "../../packages/panel/src/tasks/lived-in-variant.ts";

export const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const WEB_ROOT = path.join(REPOSITORY_ROOT, "apps", "web");

export function profileNamed(name: string): RunProfile {
  const matched = Object.values(RUN_PROFILE).find((profile) => profile === name);

  if (matched === undefined) {
    throw new Error(
      `Unknown profile "${name}". Run \`pnpm see --list\` to see available profiles.`,
    );
  }

  return matched;
}

export function stageNamed(
  name: string | undefined,
  profile: RunProfile,
): FixtureStage | undefined {
  if (name === undefined) return undefined;
  const matched = fixtureStageNamed(name);

  if (matched === undefined) {
    throw new Error(
      `Unknown stage "${name}" (expected one of ${Object.values(FIXTURE_STAGE).join(", ")})`,
    );
  }

  if (!fixtureStageApplies(matched, profile)) {
    const supported = FIXTURE_STAGES[matched].profiles.join(", ");

    throw new Error(
      `Stage "${matched}" does not apply to profile "${profile}" (supported: ${supported})`,
    );
  }

  return matched;
}

interface FixtureUrlChoices {
  readonly stage?: FixtureStage | undefined;
  readonly variant?: number | undefined;
  readonly scenario?: LivedInScenarioName | undefined;
}

export function webFixtureUrl(
  base: string,
  profile: RunProfile,
  { stage, variant, scenario }: FixtureUrlChoices = {},
): string {
  const params = new URLSearchParams({ fixture: profile });

  if (stage !== undefined) params.set("stage", stage);

  if (variant !== undefined) params.set("variant", String(variant));

  if (scenario !== undefined) params.set("scenario", scenario);

  const look = process.env.SETUP_LOOK;

  if (look !== undefined) params.set("setupLook", look);

  if (process.env.SETUP_MANY !== undefined) params.set("setupMany", "1");

  return new URL(`app?${params}`, base).toString();
}

export function scenarioNamed(
  name: string | undefined,
  profile: RunProfile,
): LivedInScenarioName | undefined {
  if (name === undefined) return undefined;
  const matched = livedInScenarioNamed(name);

  if (matched === undefined) {
    throw new Error(
      `Unknown scenario "${name}" (expected one of ${Object.values(LIVED_IN_SCENARIO).join(", ")})`,
    );
  }

  if (profile !== RUN_PROFILE.LIVED_IN) {
    throw new Error(
      `Scenarios apply only to the ${RUN_PROFILE.LIVED_IN} profile, not "${profile}"`,
    );
  }

  return matched;
}

export function variantNamed(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const variant = /^\d+$/u.test(value) ? Number(value) : Number.NaN;

  if (!Number.isSafeInteger(variant)) {
    throw new Error(`Unknown variant "${value}" (expected a whole number, 0 for the default)`);
  }

  return variant;
}
