import { RUN_PROFILE, type RunProfile } from "../../packages/host/src/app-state.ts";
import type { FixtureStage } from "../../packages/host/src/fixture-stage.ts";

export interface TipRecipe {
  readonly id: string;
  readonly profile: RunProfile;
  readonly stage?: FixtureStage;
  readonly setup?: readonly string[];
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
  {
    id: "chief-of-staff",
    profile: RUN_PROFILE.PERSON,
    setup: ["click button:Docs manager"],
    steps: ["press ControlOrMeta+Alt+N", "type Split this week's Sentry issues into tasks"],
    crop: '[role="textbox"][aria-label="Message to the agent"]',
    seconds: 6,
  },
  {
    id: "inbox-keys",
    profile: RUN_PROFILE.INBOX,
    setup: ["click button:Inbox", "click radio:Focus"],
    steps: ["press j", "press j", "press k", "press e"],
    crop: '[aria-label="Inbox cards"]',
    seconds: 7,
  },
  {
    id: "mentions",
    profile: RUN_PROFILE.PERSON,
    setup: ["click textbox:Message to the agent"],
    steps: ["type Ask @rel"],
    crop: '[role="textbox"][aria-label="Message to the agent"], [role="listbox"][aria-label="Mention"]',
    seconds: 5,
  },
  {
    id: "working-style",
    profile: RUN_PROFILE.SETTINGS_AGENTS,
    steps: ["click button:Working style: Check with me", "press ArrowDown", "press Enter"],
    crop: '[aria-label^="Working style"]',
    seconds: 6,
  },
  {
    id: "automations",
    profile: RUN_PROFILE.AUTOMATIONS,
    steps: ["click button:New automation", "click button:Type: Schedule"],
    crop: "main",
    seconds: 6,
  },
  {
    id: "slack-managers",
    profile: RUN_PROFILE.SETTINGS_WORKSPACE,
    setup: ["click button:sam@example.com actions", "press Escape"],
    steps: ["press Tab", "press Tab", "press Enter"],
    crop: 'section.ui-settings-section:has(h2:has-text("Workspace connections")), section.ui-settings-section:has(h2:has-text("Channels"))',
    seconds: 5,
  },
];
