import { RUN_PROFILE } from "@repo/host/app-state";
import { appStateNow } from "../use-app-state";
import { callShot } from "./call";
import { changesShot } from "./changes";
import { documentShot } from "./document";
import { historyShot } from "./history";
import { inboxShot } from "./inbox";
import { integrationsShot } from "./integrations";
import { pagesShot } from "./pages";
import { paletteShot } from "./palette";
import { tasksShot } from "./tasks";
import type { ShotSpec } from "./shot-spec";
import { skillsShot } from "./skills";

const BUILDERS: ReadonlyMap<string, () => ShotSpec> = new Map([
  [RUN_PROFILE.SHOT_CALL, callShot],
  [RUN_PROFILE.SHOT_DOCUMENT, documentShot],
  [RUN_PROFILE.SHOT_HISTORY, historyShot],
  [RUN_PROFILE.SHOT_INBOX, inboxShot],
  [RUN_PROFILE.SHOT_CHANGES, changesShot],
  [RUN_PROFILE.SHOT_SKILLS, skillsShot],
  [RUN_PROFILE.SHOT_PAGES, pagesShot],
  [RUN_PROFILE.SHOT_INTEGRATIONS, integrationsShot],
  [RUN_PROFILE.SHOT_TASKS, tasksShot],
  [RUN_PROFILE.SHOT_PALETTE, paletteShot],
]);

const built = new Map<string, ShotSpec>();

export function shotSpec(
  run: { readonly fixtureMode: boolean; readonly profile: string } | undefined,
): ShotSpec | undefined {
  if (run === undefined || !run.fixtureMode) return undefined;
  const build = BUILDERS.get(run.profile);
  if (build === undefined) return undefined;
  const held = built.get(run.profile);
  if (held !== undefined) return held;
  const spec = build();
  built.set(run.profile, spec);
  return spec;
}

export function currentShot(): ShotSpec | undefined {
  return shotSpec(appStateNow()?.run);
}
