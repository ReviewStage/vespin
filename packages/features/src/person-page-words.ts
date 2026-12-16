import { NEEDS_YOU } from "./inbox-list-model.js";

export const PERSON_PAGE_WORDS = {
  PERSON: "Person",
  WORKING: "Working now",
  AGENTS: "Agents",
  MANAGERS: "Managers",
  AUTOMATIONS: "Automations",
  MACHINES: "Machines",
  USAGE: "Usage",
  OPEN_USAGE: "Open in Settings",
  FORMER: "Former member",
  OUTSIDE: "Not in this workspace",
  COPY_EMAIL: "Copy email",
  EMAIL_COPIED: "Email copied",
  MANAGE: "Manage in workspace settings",
} as const;

export const PERSON_SECTION_WORDS = {
  WAITING: { YOURS: NEEDS_YOU.LABEL, THEIRS: "Waiting on their answer" },
  ASSIGNED: { YOURS: "Assigned to you", THEIRS: "Assigned" },
  CREATED: { YOURS: "Created by you", THEIRS: "Created" },
  USAGE_WHOSE: { YOURS: "Your", THEIRS: "Their" },
  NOTHING: { YOURS: "Nothing of yours here yet.", THEIRS: "Nothing of theirs here yet." },
  UNREAD: { YOURS: "Couldn't load your profile.", THEIRS: "Couldn't load their profile." },
  AUTOMATIONS_UNREAD: {
    YOURS: "Couldn't load your automations.",
    THEIRS: "Couldn't load their automations.",
  },
  MACHINES_UNREAD: {
    YOURS: "Couldn't load your machines.",
    THEIRS: "Couldn't load their machines.",
  },
} as const;

export function personWords(
  section: (typeof PERSON_SECTION_WORDS)[keyof typeof PERSON_SECTION_WORDS],
  you: boolean,
): string {
  return you ? section.YOURS : section.THEIRS;
}
