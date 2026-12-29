import { useQuery } from "@tanstack/react-query";
import { Schema } from "effect";
import { useCallback, useSyncExternalStore } from "react";
import { launchFlagOn } from "./host/launch-arguments.js";
import { replay } from "./session-replay.js";

const EARLY_ACCESS_QUERY = "early-access-features";

const EarlyAccessFeatureSchema = Schema.Struct({
  name: Schema.String,
  description: Schema.String,
  flagKey: Schema.NullOr(Schema.String),
});

export type EarlyAccessFeature = typeof EarlyAccessFeatureSchema.Type;

const decodeAnswer = Schema.decodeUnknownPromise(
  Schema.Struct({ earlyAccessFeatures: Schema.Array(EarlyAccessFeatureSchema) }),
);

async function readFeatures(): Promise<readonly EarlyAccessFeature[]> {
  if (replay === undefined) return [];
  const query = new URLSearchParams({ token: replay.apiKey, stage: "beta" });
  const answer = await fetch(`${replay.host}/api/early_access_features/?${query}`);

  return (await decodeAnswer(await answer.json())).earlyAccessFeatures;
}

export function useEarlyAccessFeatures() {
  return useQuery({ queryKey: [EARLY_ACCESS_QUERY], queryFn: readFeatures });
}

export function useFeatureFlag(flag: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => replay?.onFeatureFlags(listener) ?? (() => undefined),
    [],
  );

  return useSyncExternalStore(subscribe, () =>
    replay === undefined
      ? launchFlagOn(flag)
      : replay.isFeatureEnabled(flag, { sendFeatureFlagEvent: false }) === true,
  );
}
