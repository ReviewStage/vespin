import { type AppStateSnapshot, RUN_PROFILE } from "@repo/host/app-state";

export const DEMO_SIGN_IN = { LABEL: "Sign in", PATH: "/sign-in" } as const;

export function resetDemo(): void {
  window.location.reload();
}

export function signInFromDemo(): void {
  window.location.assign(DEMO_SIGN_IN.PATH);
}

export const DEMO_STARTERS = [
  "Ship teammate invitations & fix the ledger rounding flake",
  "What are my agents working on?",
  "What needs me right now?",
] as const;

export const DEMO_ACT_WORDS = "The demo can't do that. Sign in to try it on your own work.";

export function isDemoRun(run: {
  readonly profile: string;
  readonly fixtureMode: boolean;
}): boolean {
  return run.fixtureMode && run.profile === RUN_PROFILE.DEMO;
}

export const selectDemoRun = (state: AppStateSnapshot): boolean => isDemoRun(state.run);
