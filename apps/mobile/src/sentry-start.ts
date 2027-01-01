import { sentryUser } from "@repo/features/sentry-account";
import type { init, setTag, setUser } from "@sentry/react-native";

const BUILD_NUMBER_TAG = "build_number";

const OTA_UPDATE_TAG = "ota_update_id";

const VIEW_HIERARCHY_WITHOUT_IDENTIFIERS = {
  attachViewHierarchy: true,
  reportAccessibilityIdentifier: false,
} as const;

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
}

export function sentryStart(
  sentry: SentryStarts,
  { buildNumber, otaUpdateId }: RunningBuild,
): SentryStart {
  const tagBuild = () => {
    if (otaUpdateId !== undefined) sentry.setTag(OTA_UPDATE_TAG, otaUpdateId);

    if (buildNumber !== undefined) sentry.setTag(BUILD_NUMBER_TAG, buildNumber);
  };

  return {
    atLaunch: (options) => {
      sentry.init({ ...options, ...VIEW_HIERARCHY_WITHOUT_IDENTIFIERS });
      tagBuild();
    },
    onOptIn: (options, accountId) => {
      sentry.init({
        ...options,
        ...VIEW_HIERARCHY_WITHOUT_IDENTIFIERS,
        onReady: () => {
          tagBuild();
          sentry.setUser(sentryUser(accountId()));
        },
      });
    },
  };
}
