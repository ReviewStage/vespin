import { FEATURE_FLAG, type FeatureFlag } from "@repo/features/feature-flags";
import type { EarlyAccessFeature } from "posthog-js/dist/module.no-external";
import type { FlagClient } from "./feature-flags.js";

const LISTED = [
  {
    flagKey: FEATURE_FLAG.QUIET_TASK_NUDGES,
    name: "Nudge quiet tasks",
    description:
      "When an In progress task goes quiet for 30 minutes with nothing waiting on anyone, its Manager or agent is asked to move it on.",
  },
  {
    flagKey: FEATURE_FLAG.INBOX_VIEWS,
    name: "Inbox views",
    description: "Add the prototype Mail view beside Focus and Feed in the Inbox's view menu.",
  },
  {
    flagKey: FEATURE_FLAG.SUGGESTED_REPLIES,
    name: "Suggested replies",
    description:
      "After a Manager replies in a thread, suggest your likely next reply as gray text in the reply box. Press Tab to accept it.",
  },
];

const FEATURES: EarlyAccessFeature[] = LISTED.map((feature) => ({
  ...feature,
  stage: "beta",
  documentationUrl: null,
  payload: null,
}));

export function fixtureFlagClient(enrolled: readonly FeatureFlag[] = []): FlagClient {
  const on = new Set<string>(enrolled);
  const listeners = new Set<Parameters<FlagClient["onFeatureFlags"]>[0]>();

  return {
    getEarlyAccessFeatures: (answer) => answer(FEATURES),
    has_opted_out_capturing: () => false,
    isFeatureEnabled: (flag) => on.has(flag),
    onFeatureFlags: (listener) => {
      listeners.add(listener);

      return () => void listeners.delete(listener);
    },
    opt_in_capturing: () => undefined,
    opt_out_capturing: () => undefined,
    updateEarlyAccessFeatureEnrollment: (flag, enrolls) => {
      if (enrolls) on.add(flag);
      else on.delete(flag);

      for (const listener of listeners) listener([...on], {});
    },
  };
}
