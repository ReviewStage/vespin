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

export function webFixtureUrl(
  base: string,
  profile: RunProfile,
  stage: FixtureStage | undefined,
): string {
  const params = new URLSearchParams({ fixture: profile });

  if (stage !== undefined) params.set("stage", stage);

  return new URL(`app?${params}`, base).toString();
}
