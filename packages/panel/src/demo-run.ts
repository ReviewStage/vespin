import { PRODUCT_NAME } from "@repo/features/product-name";
import { type AppStateSnapshot, RUN_PROFILE } from "@repo/host/app-state";

export const DEMO_TITLE = `Demo — ${PRODUCT_NAME}`;

export const DEMO_SIGN_IN = { LABEL: "Sign in", PATH: "/sign-in" } as const;

export function resetDemo(): void {
  window.location.reload();
}

export function signInFromDemo(): void {
  window.location.assign(DEMO_SIGN_IN.PATH);
}

export const DEMO_STARTER = {
  RUN: "run",
  AGENTS: "agents",
  NEEDS: "needs",
} as const;

type DemoStarterKind = (typeof DEMO_STARTER)[keyof typeof DEMO_STARTER];

export interface DemoStarter {
  readonly kind: DemoStarterKind;
  readonly words: string;
  readonly what: string;
}

export const DEMO_STARTERS: readonly DemoStarter[] = [
  {
    kind: DEMO_STARTER.RUN,
    words: "Ship teammate invitations and fix the ledger rounding flake.",
    what: "Two agents take it on, and a pull request merges once you settle one call.",
  },
  {
    kind: DEMO_STARTER.AGENTS,
    words: "What are my agents working on?",
    what: "Where every agent stands, Manager by Manager.",
  },
  {
    kind: DEMO_STARTER.NEEDS,
    words: "What needs me right now?",
    what: "The decisions and reviews waiting on you.",
  },
];

export const DEMO_ACT_WORDS = "The demo can't do that. Sign in to try it on your own work.";

export function isDemoRun(run: {
  readonly profile: string;
  readonly fixtureMode: boolean;
}): boolean {
  return run.fixtureMode && run.profile === RUN_PROFILE.DEMO;
}

export const selectDemoRun = (state: AppStateSnapshot): boolean => isDemoRun(state.run);
