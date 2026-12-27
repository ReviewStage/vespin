import type { FeatureFlag } from "@repo/features/feature-flags";
import { useQuery } from "@tanstack/react-query";
import type { EarlyAccessFeature, PostHog } from "posthog-js/dist/module.no-external";
import { useEffect, useSyncExternalStore } from "react";
import { QUERY_ROOT } from "./query-keys.js";

export type FlagClient = Pick<
  PostHog,
  | "getEarlyAccessFeatures"
  | "has_opted_out_capturing"
  | "isFeatureEnabled"
  | "onFeatureFlags"
  | "opt_in_capturing"
  | "opt_out_capturing"
  | "updateEarlyAccessFeatureEnrollment"
>;

const FEATURES_ANSWER_WITHIN_MS = 10_000;

export const FLAG_CLIENT_ABSENCE = {
  STARTING: "starting",
  UNAVAILABLE: "unavailable",
  FAILED: "failed",
} as const;

type FlagClientAbsence = (typeof FLAG_CLIENT_ABSENCE)[keyof typeof FLAG_CLIENT_ABSENCE];

let client: FlagClient | undefined;

let absence: FlagClientAbsence = FLAG_CLIENT_ABSENCE.STARTING;

let wanted = false;

const listeners = new Set<() => void>();

function tell(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => void listeners.delete(listener);
}

export function explainFlagClientAbsence(why: FlagClientAbsence): void {
  if (absence === why) return;
  absence = why;
  tell();
}

export function useWantFlagClient(): void {
  useEffect(() => {
    wanted = true;
    tell();

    return () => {
      wanted = false;
      tell();
    };
  }, []);
}

export function useFlagClientWanted(): boolean {
  return useSyncExternalStore(subscribe, () => wanted);
}

export function installFlagClient(posthog: FlagClient): () => void {
  client = posthog;
  const stop = posthog.onFeatureFlags(tell);
  tell();

  return () => {
    stop();

    if (client !== posthog) return;
    client = undefined;
    tell();
  };
}

export function useFeatureFlag(
  flag: FeatureFlag | EarlyAccessFeature["flagKey"],
): boolean | undefined {
  return useSyncExternalStore(subscribe, () =>
    flag === null ? undefined : client?.isFeatureEnabled(flag, { send_event: false }),
  );
}

export function useEarlyAccessFeatures() {
  const posthog = useSyncExternalStore(subscribe, () => client);

  const missing = useSyncExternalStore(subscribe, () =>
    client === undefined ? absence : undefined,
  );

  const { data, isLoading, isError } = useQuery({
    queryKey: [QUERY_ROOT.EARLY_ACCESS_FEATURES],
    queryFn: () =>
      new Promise<readonly EarlyAccessFeature[]>((resolve, reject) => {
        setTimeout(
          () => reject(new Error("posthog-js never calls back for a request that fails")),
          FEATURES_ANSWER_WITHIN_MS,
        );
        posthog?.getEarlyAccessFeatures(resolve, true, ["beta"]);
      }),
    enabled: posthog !== undefined,
    retry: false,
  });

  return {
    data,
    isLoading: isLoading || missing === FLAG_CLIENT_ABSENCE.STARTING,
    isError: isError || missing === FLAG_CLIENT_ABSENCE.FAILED,
  };
}

export function enrollInFeature(flag: string, on: boolean): void {
  if (client === undefined) return;
  const optedOut = client.has_opted_out_capturing();

  if (optedOut) client.opt_in_capturing({ captureEventName: false });
  client.updateEarlyAccessFeatureEnrollment(flag, on);

  if (optedOut) client.opt_out_capturing();
}
