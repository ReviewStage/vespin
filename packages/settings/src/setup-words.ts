import { SETUP_AUDIENCE, type SetupAudience } from "./setup-place.js";

export const SETUP_AUDIENCE_CHOICES = [
  { value: SETUP_AUDIENCE.ME, label: "Just me" },
  { value: SETUP_AUDIENCE.TEAM, label: "With my team" },
] as const satisfies readonly { value: SetupAudience; label: string }[];

export const SETUP_WORDS = {
  AUDIENCE: "Who you'll use it with",
  GITHUB_TO: "Connect GitHub to ",
  GITHUB_TO_PERSONAL: "Connect GitHub to your personal workspace",
  GITHUB: "Connect GitHub",
} as const;
