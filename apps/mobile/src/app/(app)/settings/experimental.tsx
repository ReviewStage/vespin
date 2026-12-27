import { loadingWords } from "@repo/features/words";
import { CLIENT_GAP, type ClientGap, iosExperimentGap } from "@repo/host/contract";
import { isExperiment } from "@repo/settings";
import { EXPERIMENTAL_WORDS, featuresByName } from "@repo/settings/experimental-page";
import {
  EmptyState,
  GLYPH,
  ListSection,
  LoadingRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  ToggleRow,
} from "@repo/ui-native";
import { useRouter } from "expo-router";
import {
  type EarlyAccessFeature,
  useEarlyAccessFeatures,
  useFeatureFlag,
} from "../../../early-access.js";
import { enrollInFeature } from "../../../session-replay.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const GAP_WORDS = {
  [CLIENT_GAP.BY_DESIGN]: "Only on the desktop and the web.",
  [CLIENT_GAP.NOT_YET]: "Not on iPhone and iPad yet.",
} as const satisfies Record<ClientGap, string>;

function FeatureRow({
  feature,
  flag,
}: {
  readonly feature: EarlyAccessFeature;
  readonly flag: string;
}) {
  const router = useRouter();
  const on = useFeatureFlag(flag);
  const experiment = isExperiment(flag) ? flag : undefined;
  const gap = experiment === undefined ? undefined : iosExperimentGap(experiment);

  return (
    <ToggleRow
      label={feature.name}
      detail={gap === undefined ? feature.description : `${feature.description}\n${GAP_WORDS[gap]}`}
      on={on}
      onChange={(next) => enrollInFeature(flag, next)}
      {...(experiment === undefined
        ? undefined
        : {
            link: {
              label: EXPERIMENTAL_WORDS.SEND_FEEDBACK,
              onPress: () =>
                router.push({ pathname: SETTINGS_ROUTE.FEEDBACK, params: { experiment } }),
            },
          })}
    />
  );
}

export default function ExperimentalScreen() {
  const { data: features = [], isLoading, isError } = useEarlyAccessFeatures();

  if (!isLoading && features.length === 0) {
    return (
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <EmptyState
          title={isError ? EXPERIMENTAL_WORDS.READ_FAILED : EXPERIMENTAL_WORDS.NO_EXPERIMENTS}
          symbol={GLYPH.EXPERIMENTAL}
        />
      </Screen>
    );
  }

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      <SettingsForm>
        <ListSection title={EXPERIMENTAL_WORDS.ACCOUNT_TITLE}>
          {isLoading ? (
            <LoadingRow words={loadingWords("your experiments")} />
          ) : (
            featuresByName(features).map((feature) =>
              feature.flagKey === null ? null : (
                <FeatureRow key={feature.flagKey} feature={feature} flag={feature.flagKey} />
              ),
            )
          )}
        </ListSection>
      </SettingsForm>
    </Screen>
  );
}
