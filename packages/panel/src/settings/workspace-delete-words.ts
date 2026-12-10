import { IRREVERSIBLE_WORDS } from "@repo/features/words";

export const DELETE_WORDS = {
  PRESS: "Delete",
  VERB: "Delete workspace",
  RUNNING: "Deleting",
  DELETED: (name: string) => `${name} was deleted`,
  LINE: `Deletes it and everything in it for every member. ${IRREVERSIBLE_WORDS}`,
  GONE: "Its tasks, agents and their transcripts, automations, memory, and invitations are deleted for everyone.",
  AGENTS: "Agents still working in it stop.",
  INSTALLED:
    "The GitHub App, the Slack bot, and the Sentry integration stay installed on GitHub, Slack, and Sentry. Remove them there if you no longer need them.",
} as const;
