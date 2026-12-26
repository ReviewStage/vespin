import { RUN_PROFILE, type RunProfile } from "../../packages/host/src/app-state.ts";

export interface TipFocus {
  readonly width: number;
  readonly left: number;
  readonly top: number;
}

export interface TipRecipe {
  readonly id: string;
  readonly profile: RunProfile;
  readonly setup?: readonly string[];
  readonly steps: readonly string[];
  readonly crop: string;
  readonly focus: TipFocus;
  readonly seconds: number;
}

export const TIP_RECIPES: readonly TipRecipe[] = [
  {
    id: "command-palette",
    profile: RUN_PROFILE.LIVED_IN,
    steps: ["press ControlOrMeta+K", "type faster ios", "press Enter"],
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
    seconds: 7,
  },
  {
    id: "inbox-keys",
    profile: RUN_PROFILE.LIVED_IN,
    setup: ["click button:Inbox", "click radio:Focus"],
    steps: ["press j", "press j", "press k", "press e"],
    crop: '[aria-label="Inbox cards"] .ui-card-stack-card',
    focus: { width: 560, left: -10, top: -24 },
    seconds: 7,
  },
  {
    id: "mentions",
    profile: RUN_PROFILE.LIVED_IN,
    setup: ["click button:Build the new booking page", "click textbox:Message to the agent"],
    steps: ["type Ask @priya", "press Enter", "type  to review the booking page"],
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
      "click button:Working style: Check with me",
      "press Escape",
    ],
    steps: ["click button:Working style: Check with me", "press ArrowDown", "press Enter"],
    crop: '[aria-label^="Working style:"]',
    focus: { width: 620, left: -410, top: -215 },
    seconds: 6,
  },
  {
    id: "automations",
    profile: RUN_PROFILE.LIVED_IN,
    setup: ["press ControlOrMeta+K", "type automations", "press Enter"],
    steps: ["click button:New automation", "click button:Runs: Weekdays"],
    crop: "main",
    focus: { width: 560, left: 20, top: 20 },
    seconds: 6,
  },
  {
    id: "slack-managers",
    profile: RUN_PROFILE.LIVED_IN,
    setup: ["click button:Chief of Staff"],
    steps: ["click button:Billing manager", "hover link:Slack"],
    crop: '[data-row-key="lived-in-billing-3"], [data-row-key="lived-in-billing-4"]',
    focus: { width: 520, left: -20, top: -40 },
    seconds: 6,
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
