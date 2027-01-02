import { sentryUser } from "@repo/features/sentry-account";
import type { init, setTag, setUser } from "@sentry/react-native";
import { type NetworkContext, networkTags } from "./network-context.js";

const BUILD_NUMBER_TAG = "build_number";

const OTA_UPDATE_TAG = "ota_update_id";

const VIEW_HIERARCHY_WITHOUT_IDENTIFIERS = {
  attachViewHierarchy: true,
  reportAccessibilityIdentifier: false,
} as const;

const WITHOUT_NATIVE_BREADCRUMBS = { enableAutoBreadcrumbTracking: false } as const;

type SentryOptions = Parameters<typeof init>[0];

interface SentryStarts {
  readonly init: typeof init;
  readonly setTag: typeof setTag;
  readonly setUser: typeof setUser;
}

interface RunningBuild {
  readonly buildNumber: string | undefined;
  readonly otaUpdateId: string | undefined;
}

export interface SentryStart {
  readonly atLaunch: (options: SentryOptions) => void;
  readonly onOptIn: (options: SentryOptions, accountId: () => string | undefined) => void;
  readonly tagNetwork: (context: NetworkContext) => void;
}

export function sentryStart(
  sentry: SentryStarts,
  { buildNumber, otaUpdateId }: RunningBuild,
): SentryStart {
  let network: NetworkContext | undefined;

  const tagBuild = () => {
    if (otaUpdateId !== undefined) sentry.setTag(OTA_UPDATE_TAG, otaUpdateId);

    if (buildNumber !== undefined) sentry.setTag(BUILD_NUMBER_TAG, buildNumber);
  };

  const sendNetwork = () => {
    if (network === undefined) return;

    for (const [tag, value] of Object.entries(networkTags(network))) sentry.setTag(tag, value);
  };

  return {
    atLaunch: (options) => {
      sentry.init({
        ...options,
        ...VIEW_HIERARCHY_WITHOUT_IDENTIFIERS,
        ...WITHOUT_NATIVE_BREADCRUMBS,
      });
      tagBuild();
    },
    onOptIn: (options, accountId) => {
      sentry.init({
        ...options,
        ...VIEW_HIERARCHY_WITHOUT_IDENTIFIERS,
        ...WITHOUT_NATIVE_BREADCRUMBS,
        onReady: () => {
          tagBuild();
          sendNetwork();
          sentry.setUser(sentryUser(accountId()));
        },
      });
    },
    tagNetwork: (context) => {
      network = context;
      sendNetwork();
    },
  };
}
