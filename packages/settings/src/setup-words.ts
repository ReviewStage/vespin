/**
 * setup-words.ts -- the words every client's setup says about the workspace it sets up: what each audience makes, whose plan an agent runs on, and the workspace GitHub connects to.
 *
 * A new account's first workspace is its personal one, and With my team
 * makes a new one rather than joining one, so each choice says which. A
 * workspace's own name is a person's words, which a client draws masked
 * where it records the screen, so the words here stand around it.
 */

import { SETUP_AUDIENCE, type SetupAudience } from "./setup-place.js";

/** The audiences Welcome offers, each with what it sets up under its name. */
export const SETUP_AUDIENCE_CHOICES = [
  { value: SETUP_AUDIENCE.ME, label: "Just me", detail: "Set up your personal workspace" },
  { value: SETUP_AUDIENCE.TEAM, label: "With my team", detail: "Create a workspace for your team" },
] as const satisfies readonly { value: SetupAudience; label: string; detail: string }[];

/** What the setup steps say about the workspace and the account. */
export const SETUP_WORDS = {
  AUDIENCE: "Who you'll use it with",
  /** Connect an agent's line, for every audience: each member's agents run on their own access. */
  AGENT_PLAN: "Agents you start run on your own plan or API key.",
  /** Connect GitHub's title, before the workspace's name or for a personal workspace. */
  GITHUB_TO: "Connect GitHub to ",
  GITHUB_TO_PERSONAL: "Connect GitHub to your personal workspace",
  GITHUB: "Connect GitHub",
} as const;
