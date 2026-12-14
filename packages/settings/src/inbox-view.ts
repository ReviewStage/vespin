import { Schema } from "effect";
import { type AccountExperiment, EXPERIMENT, type ExperimentChoices } from "./experiments.js";

export const INBOX_VIEW = {
  FEED: "feed",
  PRIORITY: "priority",
  FOCUS: "focus",
  MAIL: "mail",
} as const;

export type InboxView = (typeof INBOX_VIEW)[keyof typeof INBOX_VIEW];

export const INBOX_VIEW_LIST: readonly InboxView[] = Object.values(INBOX_VIEW);

export const isInboxView = Schema.is(Schema.Literals(INBOX_VIEW_LIST));

export const INBOX_VIEW_LABEL = {
  [INBOX_VIEW.FEED]: "Feed (default)",
  [INBOX_VIEW.PRIORITY]: "Priority",
  [INBOX_VIEW.FOCUS]: "Focus",
  [INBOX_VIEW.MAIL]: "Mail",
} as const satisfies Record<InboxView, string>;

const FEED_ALONE: readonly InboxView[] = [INBOX_VIEW.FEED];

const INBOX_VIEW_FLAG: Readonly<Partial<Record<InboxView, AccountExperiment>>> = {
  [INBOX_VIEW.PRIORITY]: EXPERIMENT.INBOX_PRIORITY_VIEW,
  [INBOX_VIEW.FOCUS]: EXPERIMENT.INBOX_FOCUS_VIEW,
  [INBOX_VIEW.MAIL]: EXPERIMENT.INBOX_MAIL_VIEW,
};

interface InboxViewWrite {
  readonly experiment: AccountExperiment;
  readonly on: boolean;
}

function flaggedOn(choices: ExperimentChoices, view: InboxView): boolean {
  const flag = INBOX_VIEW_FLAG[view];

  return flag !== undefined && choices[flag] === true;
}

function inboxViewsOn(choices: ExperimentChoices): boolean {
  return choices[EXPERIMENT.INBOX_VIEWS] === true;
}

export function shownInboxViews(choices: ExperimentChoices): readonly InboxView[] {
  return inboxViewsOn(choices) ? INBOX_VIEW_LIST : FEED_ALONE;
}

export function chosenInboxView(choices: ExperimentChoices): InboxView {
  if (!inboxViewsOn(choices)) return INBOX_VIEW.FEED;

  return INBOX_VIEW_LIST.find((view) => flaggedOn(choices, view)) ?? INBOX_VIEW.FEED;
}

export function inboxViewWrites(
  choices: ExperimentChoices,
  next: InboxView,
): readonly InboxViewWrite[] {
  const asked: readonly InboxViewWrite[] = [
    { experiment: EXPERIMENT.INBOX_VIEWS, on: next !== INBOX_VIEW.FEED },
    ...INBOX_VIEW_LIST.flatMap((view) => {
      const flag = INBOX_VIEW_FLAG[view];

      return flag === undefined ? [] : [{ experiment: flag, on: view === next }];
    }),
  ];

  const writes = asked.filter(({ experiment, on }) => (choices[experiment] === true) !== on);

  return writes.toSorted((one, other) => Number(other.on) - Number(one.on));
}
