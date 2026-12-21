import { PANEL_PATH } from "@repo/features/link-home";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import type { PortActKind } from "@repo/host/contract";
import { FIXTURE_STAGE, fixtureStageApplies } from "@repo/host/fixture-stage";

export const DEMO_TITLE = `Demo — ${PRODUCT_NAME}`;

export const DEMO_WEB_PATH = PANEL_PATH;

export const DEMO_REFUSED_WRITES: ReadonlySet<PortActKind> = new Set([
  ACT_KIND.AGENTS_START,
  ACT_KIND.TASKS_START,
  ACT_KIND.MEMORIES_SAVE,
  ACT_KIND.PULL_REQUESTS_ACTION,
]);

export const DEMO_ACT_WORDS = "The demo can't do that. Sign in to try it on your own work.";

export const DEMO_FEEDBACK_REFUSED = {
  delivered: false,
  reason: "The demo can't send feedback. Sign in to send it to us.",
} as const;

export function isDemoRun(run: {
  readonly profile: string;
  readonly fixtureMode: boolean;
  readonly fixtureStage?: string | undefined;
}): boolean {
  return (
    run.fixtureMode &&
    run.fixtureStage === FIXTURE_STAGE.PUBLIC_DEMO &&
    fixtureStageApplies(FIXTURE_STAGE.PUBLIC_DEMO, run.profile)
  );
}

export const selectDemoRun = (state: AppStateSnapshot): boolean => isDemoRun(state.run);
