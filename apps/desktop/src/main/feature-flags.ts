import type { init, PostHog } from "@posthog/electron/main";
import { jsonStateFile } from "@repo/device/node";
import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { POSTHOG_PROXY } from "@repo/features/posthog-proxy";
import { buildCarriesDeveloperIdSigning } from "@repo/host/app-identity";
import { isWireArray } from "@repo/wire";
import { Effect, Layer, type Scope, Stream } from "effect";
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
  "appVersion" | "environment" | "packaged" | "report" | "runMode" | "stateRoot"
>;

const SHUTDOWN_WAIT_MS = 2_000;

const LAUNCH_FLAGS_FILE = "launch-flags.json";

const LAUNCH_FLAGS = [FEATURE_FLAG.ACCOUNT_DATABASE, FEATURE_FLAG.DESKTOP_HOST_PROCESS] as const;

type LaunchFlag = (typeof LAUNCH_FLAGS)[number];

function keptLaunchFlags({ stateRoot, report }: FlagsConfig) {
  return jsonStateFile<readonly LaunchFlag[]>({
    directory: () => stateRoot,
    fileName: LAUNCH_FLAGS_FILE,
    read: ({ enabled }) =>
      isWireArray(enabled) ? LAUNCH_FLAGS.filter((flag) => enabled.includes(flag)) : undefined,
    write: (enabled) => ({ enabled: [...enabled] }),
    report,
  });
}

type FollowingClient = Pick<
  PostHog,
  | "getDistinctId"
  | "group"
  | "identify"
  | "optIn"
  | "optOut"
  | "reset"
  | "setPersonPropertiesForFlags"
>;

type OpenPostHog = (
  options: Parameters<typeof init>[0],
) => FollowingClient & Pick<PostHog, "isFeatureEnabled" | "ready" | "shutdown">;

export const openPostHog = Effect.fnUntraced(function* (
  config: FlagsConfig,
  open: OpenPostHog,
): Effect.fn.Return<ReturnType<OpenPostHog> | undefined, never, Scope.Scope> {
  const token = projectToken();

  if (!token || !config.runMode.sendsNetwork) return undefined;

  return yield* Effect.acquireRelease(
    Effect.try({
      try: () =>
        open({
          projectToken: token,
          host: `${LINK_ORIGIN}${POSTHOG_PROXY.PATH}`,
          defaultOptIn: false,
          captureAppLifecycleEvents: false,
          disableGeoip: true,
          preloadFeatureFlags: false,
          onError: (error) => config.report(`PostHog: ${String(error)}`),
        }),
      catch: String,
    }),
    (posthog) =>
      Effect.tryPromise(() => posthog.shutdown(SHUTDOWN_WAIT_MS)).pipe(
        Effect.catch((error) =>
          Effect.sync(() => config.report(`PostHog did not shut down: ${String(error.cause)}`)),
        ),
      ),
  ).pipe(
    Effect.tap((posthog) => Effect.tryPromise({ try: () => posthog.ready(), catch: String })),
    Effect.catch((failure) =>
      Effect.sync(() => {
        config.report(`PostHog did not open, so launch flags stay as last kept: ${failure}`);

        return undefined;
      }),
    ),
  );
});

export function flagEnabledAtLaunch(flag: LaunchFlag, config: FlagsConfig): boolean {
  const named = config.packaged ? undefined : config.environment.APP_ROLLOUTS;

  if (named !== undefined) return named.split(",").includes(flag);

  return keptLaunchFlags(config).read()?.includes(flag) ?? false;
}

interface PostHogMember {
  readonly accountId: string | undefined;
  readonly sharing: boolean | undefined;
  readonly workspaceId: string | undefined;
}

export const followAccountInPostHog = Effect.fnUntraced(function* (
  posthog: FollowingClient,
  config: FlagsConfig,
  members: Stream.Stream<PostHogMember>,
) {
  let followed: string | undefined;
  let shared: boolean | undefined;
  let grouped: string | undefined;

  const followAccount = async (accountId: string | undefined) => {
    if (
      followed !== undefined ||
      (accountId !== undefined && posthog.getDistinctId() !== accountId)
    ) {
      await posthog.reset();
      followed = undefined;
      grouped = undefined;
    }

    if (accountId === undefined) return;
    await posthog.identify(accountId);
    await posthog.setPersonPropertiesForFlags({
      platform: PRODUCT_PLATFORM.DESKTOP,
      app_version: config.appVersion,
    });
    followed = accountId;
  };

  const release = config.packaged && buildCarriesDeveloperIdSigning();

  const follow = async ({ accountId, sharing: shares, workspaceId }: PostHogMember) => {
    const sharing = release ? shares : false;

    if (sharing !== undefined && sharing !== shared) {
      await (sharing ? posthog.optIn() : posthog.optOut());
      shared = sharing;
      grouped = undefined;
    }

    if (accountId !== followed) await followAccount(accountId);

    if (accountId === undefined || workspaceId === undefined || workspaceId === grouped) return;
    await posthog.group("workspace", workspaceId);
    grouped = workspaceId;
  };

  yield* Stream.runForEach(members, (member) =>
    Effect.tryPromise(() => follow(member)).pipe(
      Effect.catch((error) =>
        Effect.sync(() => config.report(`PostHog could not follow the account: ${error.message}`)),
      ),
    ),
  );
});

export const postHogLayer = (
  config: FlagsConfig,
  open: OpenPostHog,
  members: Stream.Stream<PostHogMember>,
): Layer.Layer<never> =>
  Layer.effectDiscard(
    Effect.forkScoped(
      Effect.gen(function* () {
        const posthog = yield* openPostHog(config, open);

        if (posthog === undefined) return;

        const keepLaunchFlags = Effect.sync(() => {
          keptLaunchFlags(config).update(() =>
            LAUNCH_FLAGS.filter((flag) => posthog.isFeatureEnabled(flag, { defaultValue: false })),
          );
        });

        yield* keepLaunchFlags;
        yield* Effect.addFinalizer(() => keepLaunchFlags);
        yield* followAccountInPostHog(posthog, config, members);
      }),
    ),
  );
