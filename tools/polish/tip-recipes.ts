import { RUN_PROFILE, type RunProfile } from "../../packages/host/src/app-state.ts";
import type { Theme } from "./driver.ts";
import { TIP_CLIP } from "./tip-clip-budget.ts";

export const MOTION_ZOOM = 2;

export const MOTION_FRAME = {
  WIDTH: TIP_CLIP.WIDTH * MOTION_ZOOM,
  HEIGHT: TIP_CLIP.HEIGHT * MOTION_ZOOM,
} as const;

export interface TipFocus {
  readonly width: number;
  readonly left: number;
  readonly top: number;
}

export interface RecordedTip {
  readonly id: string;
  readonly profile: RunProfile;
  readonly setup?: readonly string[];
  readonly steps: readonly string[];
  readonly keycaps?: readonly string[];
  readonly crop: string;
  readonly focus: TipFocus;
  readonly seconds: number;
}

export interface MotionTip {
  readonly id: string;
  readonly compose: (theme: Theme, seconds: number, styles: string) => Promise<string>;
  readonly posterSeconds: number;
  readonly seconds: number;
}

export type TipRecipe = RecordedTip | MotionTip;

export const TIP_RECIPES: readonly TipRecipe[] = [
  {
    id: "command-palette",
    profile: RUN_PROFILE.LIVED_IN,
    steps: ["press ControlOrMeta+K", "type ios autocorrect", "press Enter"],
    crop: '[role="dialog"][aria-label="Command palette"]',
    focus: { width: 520, left: -28, top: -44 },
    seconds: 7,
  },
  {
    id: "chief-of-staff",
    profile: RUN_PROFILE.LIVED_IN,
    setup: ["click button:Chief of Staff"],
    steps: [
      "click textbox:Message to the agent",
      "type Split the phone answers work into tasks for Charles",
    ],
    crop: '[role="textbox"][aria-label="Message to the agent"]',
    focus: { width: 520, left: -28, top: -250 },
    seconds: 8,
  },
  {
    id: "inbox-keys",
    profile: RUN_PROFILE.LIVED_IN,
    setup: ["click button:Inbox", "click radio:Focus"],
    steps: ["press j", "press j", "press k", "press e"],
    keycaps: ["j", "k", "e"],
    crop: '[aria-label="Inbox cards"] .ui-card-stack-card',
    focus: { width: 560, left: -10, top: -14 },
    seconds: 7,
  },
  {
    id: "mentions",
    profile: RUN_PROFILE.LIVED_IN,
    setup: ["click button:Cut the v0.64.0 release", "click textbox:Message to the agent"],
    steps: ["type Ask @charles", "press Enter", "type  to try the new build"],
    crop: '[role="textbox"][aria-label="Message to the agent"]',
    focus: { width: 420, left: -20, top: -170 },
    seconds: 7,
  },
  {
    id: "working-style",
    profile: RUN_PROFILE.LIVED_IN,
    setup: [
      "press ControlOrMeta+K",
      "type working style",
      "press Enter",
      "click combobox:Working style",
      "press Escape",
    ],
    steps: ["click combobox:Working style", "press ArrowDown", "press Enter"],
    crop: '[role="combobox"][aria-label="Working style"]',
    focus: { width: 720, left: -422, top: -120 },
    seconds: 6,
  },
  {
    id: "automations",
    profile: RUN_PROFILE.LIVED_IN,
    setup: ["press ControlOrMeta+K", "type automations", "press Enter"],
    steps: ["click button:New automation", "click combobox:Runs"],
    crop: "main",
    focus: { width: 560, left: 20, top: 80 },
    seconds: 6,
  },
  {
    id: "slack-managers",
    compose: async (theme, seconds, styles) => {
      const { slackManagersMotion } = await import("./tip-motion.tsx");

      return slackManagersMotion(theme, seconds, styles);
    },
    posterSeconds: 6.1,
    seconds: 7,
  },
];

export function recipesNamed(ids: readonly string[]): readonly TipRecipe[] {
  if (ids.length === 0) return TIP_RECIPES;
  const unknown = ids.filter((id) => !TIP_RECIPES.some((recipe) => recipe.id === id));

  if (unknown.length > 0) {
    throw new Error(
      `Unknown tip: ${unknown.join(", ")} (expected ${TIP_RECIPES.map((recipe) => recipe.id).join(", ")})`,
    );
  }

  return TIP_RECIPES.filter((recipe) => ids.includes(recipe.id));
}
