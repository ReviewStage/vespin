import { type AccountExperiment, EXPERIMENT, type ExperimentChoices } from "./experiments.js";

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

const STORED_VIEW_ORDER: readonly InboxView[] = [
  INBOX_VIEW.FEED,
  INBOX_VIEW.PRIORITY,
  INBOX_VIEW.FOCUS,
  INBOX_VIEW.MAIL,
];

const INBOX_VIEW_FLAG: Readonly<Partial<Record<InboxView, AccountExperiment>>> = {
  [INBOX_VIEW.PRIORITY]: EXPERIMENT.INBOX_PRIORITY_VIEW,
  [INBOX_VIEW.FOCUS]: EXPERIMENT.INBOX_FOCUS_VIEW,
  [INBOX_VIEW.MAIL]: EXPERIMENT.INBOX_MAIL_VIEW,
};

function flaggedOn(choices: ExperimentChoices, view: InboxView): boolean {
  const flag = INBOX_VIEW_FLAG[view];

  return flag !== undefined && choices[flag] === true;
}

function inboxViewsOn(choices: ExperimentChoices): boolean {
  return choices[EXPERIMENT.INBOX_VIEWS] === true;
}

export function shownInboxViews(choices: ExperimentChoices): readonly InboxView[] {
  return inboxViewsOn(choices) ? EXPERIMENT_VIEWS : EVERYONE_VIEWS;
}

export function chosenInboxView(choices: ExperimentChoices): InboxView {
  if (!inboxViewsOn(choices)) return INBOX_VIEW.FEED;

  return STORED_VIEW_ORDER.find((view) => flaggedOn(choices, view)) ?? INBOX_VIEW.FEED;
}
