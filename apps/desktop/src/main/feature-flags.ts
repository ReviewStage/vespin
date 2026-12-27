import type { init, PostHog } from "@posthog/electron/main";
import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import type { FeatureFlag } from "@repo/features/feature-flags";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { POSTHOG_PROXY } from "@repo/features/posthog-proxy";
import { Effect, Stream } from "effect";
import type { DesktopConfig } from "./services/desktop-config";

declare const PACKAGED_POSTHOG_PROJECT_API_KEY: string | undefined;

function projectToken(): string {
  try {
    return PACKAGED_POSTHOG_PROJECT_API_KEY ?? "";
  } catch {
    return "";
  }
}

type FlagsConfig = Pick<
  DesktopConfig,
  "appVersion" | "environment" | "packaged" | "report" | "runMode"
>;

export const openPostHog = Effect.fnUntraced(function* (
  config: FlagsConfig,
  open: typeof init,
): Effect.fn.Return<PostHog | undefined> {
  const token = projectToken();

  if (!token || !config.runMode.sendsNetwork) return undefined;

  return yield* Effect.tryPromise({
    try: async () => {
      const posthog = open({
        projectToken: token,
        host: `${LINK_ORIGIN}${POSTHOG_PROXY.PATH}`,
        defaultOptIn: false,
        captureAppLifecycleEvents: false,
        disableGeoip: true,
        preloadFeatureFlags: false,
        onError: (error) => config.report(`PostHog: ${String(error)}`),
      });

      await posthog.ready();

      return posthog;
    },
    catch: String,
  }).pipe(
    Effect.catch((failure) =>
      Effect.sync(() => {
        config.report(`PostHog did not open, so every flag is off: ${failure}`);

        return undefined;
      }),
    ),
  );
});

export function flagEnabledAtLaunch(
  posthog: Pick<PostHog, "isFeatureEnabled"> | undefined,
  flag: FeatureFlag,
  config: FlagsConfig,
): boolean {
  if (!config.packaged) return config.environment.APP_ROLLOUTS?.split(",").includes(flag) ?? false;

  return posthog?.isFeatureEnabled(flag, { defaultValue: false }) ?? false;
}

type FollowingClient = Pick<
  PostHog,
  "getDistinctId" | "identify" | "optIn" | "optOut" | "reset" | "setPersonPropertiesForFlags"
>;

interface PostHogMember {
  readonly accountId: string | undefined;
  readonly sharing: boolean | undefined;
}

export const followAccountInPostHog = Effect.fnUntraced(function* (
  posthog: FollowingClient,
  config: FlagsConfig,
  members: Stream.Stream<PostHogMember>,
) {
  let followed: string | undefined;
  let shared: boolean | undefined;

  const follow = async ({ accountId, sharing }: PostHogMember) => {
    if (sharing !== undefined && sharing !== shared) {
      await (sharing ? posthog.optIn() : posthog.optOut());
      shared = sharing;
    }

    if (accountId === followed) return;

    if (
      followed !== undefined ||
      (accountId !== undefined && posthog.getDistinctId() !== accountId)
    ) {
      await posthog.reset();
      followed = undefined;
    }

    if (accountId === undefined) return;
    await posthog.identify(accountId);
    await posthog.setPersonPropertiesForFlags({
      platform: PRODUCT_PLATFORM.DESKTOP,
      app_version: config.appVersion,
    });
    followed = accountId;
  };

  yield* Stream.runForEach(members, (member) =>
    Effect.tryPromise(() => follow(member)).pipe(
      Effect.catch((error) =>
        Effect.sync(() => config.report(`PostHog could not follow the account: ${error.message}`)),
      ),
    ),
  );
});
