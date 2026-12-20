import { EXPERIMENT, type ExperimentChoices } from "./experiments.js";

export const INBOX_VIEW = {
  FEED: "feed",
  PRIORITY: "priority",
  FOCUS: "focus",
  MAIL: "mail",
} as const;

export type InboxView = (typeof INBOX_VIEW)[keyof typeof INBOX_VIEW];

const EVERYONE_VIEWS: readonly InboxView[] = [INBOX_VIEW.FOCUS, INBOX_VIEW.FEED];

const EXPERIMENT_VIEWS: readonly InboxView[] = [
  ...EVERYONE_VIEWS,
  INBOX_VIEW.MAIL,
  INBOX_VIEW.PRIORITY,
];

function inboxViewsOn(choices: ExperimentChoices): boolean {
  return choices[EXPERIMENT.INBOX_VIEWS] === true;
}

export function shownInboxViews(choices: ExperimentChoices): readonly InboxView[] {
  return inboxViewsOn(choices) ? EXPERIMENT_VIEWS : EVERYONE_VIEWS;
}
