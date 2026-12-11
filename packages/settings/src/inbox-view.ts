import { Schema } from "effect";
import { type AccountExperiment, EXPERIMENT, type ExperimentChoices } from "./experiments.js";

export const INBOX_VIEW = {
  FEED: "feed",
} as const;

export type InboxView = (typeof INBOX_VIEW)[keyof typeof INBOX_VIEW];

export const INBOX_VIEW_LIST: readonly InboxView[] = Object.values(INBOX_VIEW);

export const isInboxView = Schema.is(Schema.Literals(INBOX_VIEW_LIST));

export const INBOX_VIEW_LABEL = {
  [INBOX_VIEW.FEED]: "Feed",
} as const satisfies Record<InboxView, string>;

export const INBOX_VIEW_WORDS = {
  LABEL: "Inbox view",
  DETAIL: "The view your Inbox opens on.",
} as const;

const FEED_ALONE: readonly InboxView[] = [INBOX_VIEW.FEED];

const INBOX_VIEW_FLAG: Readonly<Partial<Record<InboxView, AccountExperiment>>> = {};

interface InboxViewWrite {
  readonly experiment: AccountExperiment;
  readonly on: boolean;
}

function flaggedOn(choices: ExperimentChoices, view: InboxView): boolean {
  const flag = INBOX_VIEW_FLAG[view];

  return flag !== undefined && choices[flag] === true;
}

export function inboxViewsOn(choices: ExperimentChoices): boolean {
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
  const writes = INBOX_VIEW_LIST.flatMap((view) => {
    const flag = INBOX_VIEW_FLAG[view];
    const on = view === next;

    return flag === undefined || (choices[flag] === true) === on ? [] : [{ experiment: flag, on }];
  });

  return writes.toSorted((one, other) => Number(other.on) - Number(one.on));
}
