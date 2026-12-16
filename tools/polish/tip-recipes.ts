import { RUN_PROFILE, type RunProfile } from "../../packages/host/src/app-state.ts";
import type { FixtureStage } from "../../packages/host/src/fixture-stage.ts";

export interface TipRecipe {
  readonly id: string;
  readonly profile: RunProfile;
  readonly stage?: FixtureStage;
  readonly steps: readonly string[];
  readonly crop: string;
  readonly seconds: number;
  readonly sidebar?: true;
}

export const TIP_RECIPES: readonly TipRecipe[] = [
  {
    id: "command-palette",
    profile: RUN_PROFILE.PERSON,
    steps: ["press ControlOrMeta+K", "type inbox", "press Enter"],
    crop: '[role="dialog"][aria-label="Command palette"]',
    seconds: 6,
  },
];
