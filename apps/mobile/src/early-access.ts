import { useQuery } from "@tanstack/react-query";
import { Schema } from "effect";
import { useSyncExternalStore } from "react";
import { launchFlagOn } from "./host/launch-arguments.js";
import { flagOnNow, replay } from "./session-replay.js";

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
  const client = await replay;
  const query = new URLSearchParams({ token: client.apiKey, stage: "beta" });
  const answer = await fetch(`${client.host}/api/early_access_features/?${query}`);

  return (await decodeAnswer(await answer.json())).earlyAccessFeatures;
}

export function useEarlyAccessFeatures() {
  return useQuery({ queryKey: [EARLY_ACCESS_QUERY], queryFn: readFeatures });
}

function hearFlags(listener: () => void): () => void {
  let stop: (() => void) | undefined;
  let live = true;

  replay?.then(
    (client) => {
      if (!live) return;
      stop = client.onFeatureFlags(listener);
      listener();
    },
    () => undefined,
  );

  return () => {
    live = false;
    stop?.();
  };
}

export function useFeatureFlag(flag: string): boolean {
  return useSyncExternalStore(hearFlags, () =>
    replay === undefined ? launchFlagOn(flag) : flagOnNow(flag),
  );
}
