import { FEEDBACK_WORDS } from "@repo/features/feedback";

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

export function feedbackTitle(featureName: string | undefined): string {
  return featureName === undefined ? FEEDBACK_WORDS.TITLE : `Feedback on ${featureName}`;
}
