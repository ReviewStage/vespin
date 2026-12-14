import { SETUP_AUDIENCE, type SetupAudience } from "./setup-place.js";

export const SETUP_AUDIENCE_CHOICES = [
  {
    value: SETUP_AUDIENCE.ME,
    label: "Just me",
    detail: "A private workspace for you. You can invite people later.",
  },
  {
    value: SETUP_AUDIENCE.TEAM,
    label: "With my team",
    detail: "A shared workspace for your team's agents and tasks.",
  },
] as const satisfies readonly { value: SetupAudience; label: string; detail: string }[];

export const SETUP_WORDS = {
  AUDIENCE: "Who you'll use it with",
  GITHUB: "Connect GitHub",
  AGENT: "Choose what powers your agents",
  AGENT_DETAIL: "Use your Claude or ChatGPT plan, or an API key.",
} as const;
