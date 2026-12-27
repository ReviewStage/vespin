import { FEEDBACK_WORDS } from "@repo/features/feedback";
import { EXPERIMENTS, type Experiment } from "./experiments.js";

export const EXPERIMENTAL_WORDS = {
  NO_EXPERIMENTS: "No experiments.",
  READ_FAILED: "Couldn't load your experiments.",
  ACCOUNT_TITLE: "Just for you",
  SEND_FEEDBACK: "Send feedback",
} as const;

export function featuresByName<Feature extends { readonly name: string }>(
  features: readonly Feature[],
): readonly Feature[] {
  return features.toSorted((one, other) => one.name.localeCompare(other.name, "en"));
}

export function feedbackTitle(about: Experiment | undefined): string {
  const experiment = EXPERIMENTS.find((entry) => entry.key === about);

  return experiment === undefined ? FEEDBACK_WORDS.TITLE : `Feedback on ${experiment.name}`;
}
