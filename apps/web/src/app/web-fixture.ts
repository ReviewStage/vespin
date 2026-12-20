import { RUN_PROFILE, type RunProfile } from "@repo/host/app-state";
import { type FixtureStage, fixtureStageNamed } from "@repo/host/fixture-stage";

const FIXTURE_PARAMETER = "fixture";
const STAGE_PARAMETER = "stage";

export interface WebFixture {
  readonly profile: RunProfile;
  readonly stage?: FixtureStage | undefined;
}

export function developmentFixtureProfile(search: string): RunProfile | undefined {
  if (!import.meta.env.DEV) return undefined;
  const named = new URLSearchParams(search).get(FIXTURE_PARAMETER);

  return Object.values(RUN_PROFILE).find((profile) => profile === named);
}

export function developmentFixture(search: string): WebFixture | undefined {
  const profile = developmentFixtureProfile(search);

  if (profile === undefined) return undefined;

  return { profile, stage: fixtureStageNamed(new URLSearchParams(search).get(STAGE_PARAMETER)) };
}
