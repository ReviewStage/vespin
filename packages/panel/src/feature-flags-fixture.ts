import type { FeatureFlag } from "@repo/features/feature-flags";
import { LISTED_EXPERIMENTS } from "@repo/settings";
import type { EarlyAccessFeature } from "posthog-js/dist/module.no-external";
import type { FlagClient } from "./feature-flags.js";

const FEATURES: EarlyAccessFeature[] = LISTED_EXPERIMENTS.map(({ key, name, detail }) => ({
  name,
  description: detail,
  stage: "beta",
  documentationUrl: null,
  payload: null,
  flagKey: key,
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
