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
  SHOW_TASKS: { YOURS: "Show my tasks in the sidebar", THEIRS: "Show their tasks in the sidebar" },
  USAGE_WHOSE: { YOURS: "Your", THEIRS: "Their" },
  NOTHING: { YOURS: "Nothing of yours here yet.", THEIRS: "Nothing of theirs here yet." },
  UNREAD: { YOURS: "Your profile could not be read.", THEIRS: "Their profile could not be read." },
  AUTOMATIONS_UNREAD: {
    YOURS: "Your automations could not be read.",
    THEIRS: "Their automations could not be read.",
  },
  MACHINES_UNREAD: {
    YOURS: "Your machines could not be read.",
    THEIRS: "Their machines could not be read.",
  },
} as const;

export function personWords(
  section: (typeof PERSON_SECTION_WORDS)[keyof typeof PERSON_SECTION_WORDS],
  you: boolean,
): string {
  return you ? section.YOURS : section.THEIRS;
}
