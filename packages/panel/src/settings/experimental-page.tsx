import { loadingWords, SIGNED_OUT_WORDS } from "@repo/features/words";
import { isExperiment } from "@repo/settings";
import { EXPERIMENTAL_WORDS, featuresByName } from "@repo/settings/experimental-page";
import { EXPERIMENT_ANCHOR } from "@repo/settings/settings-anchors";
import {
  EmptyState,
  SETTINGS_SKELETON_CONTROL,
  type SettingsRowSkeletonLayout,
  SettingsRowStateLine,
  SettingsRowsSkeleton,
  SettingsSection,
  TEXT_BUTTON_TONE,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextButton,
} from "@repo/ui";
import { FlaskConicalIcon } from "lucide-react";
import type { EarlyAccessFeature } from "posthog-js/dist/module.no-external";
import { enrollInFeature, useEarlyAccessFeatures, useFeatureFlag } from "../feature-flags.js";
import { useOpenFeedback } from "../open-feedback.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SwitchRow } from "./switch-row.js";

const EXPERIMENTS_SKELETON: readonly SettingsRowSkeletonLayout[] = [
  { described: true, controls: [SETTINGS_SKELETON_CONTROL.SWITCH] },
];

function FeatureRow({
  feature,
  flag,
}: {
  feature: EarlyAccessFeature;
  flag: string;
}): React.JSX.Element {
  const on = useFeatureFlag(flag) === true;
  const openFeedback = useOpenFeedback();
  const experiment = isExperiment(flag) ? flag : undefined;

  return (
    <SwitchRow
      label={feature.name}
      {...(experiment === undefined ? undefined : { anchor: EXPERIMENT_ANCHOR[experiment] })}
      detail={
        <>
          {feature.description}
          {experiment === undefined ? null : (
            <SettingsRowStateLine block>
              <TextButton tone={TEXT_BUTTON_TONE.ACCENT} onClick={() => openFeedback(experiment)}>
                {EXPERIMENTAL_WORDS.SEND_FEEDBACK}
              </TextButton>
            </SettingsRowStateLine>
          )}
        </>
      }
      checked={on}
      onChange={(next) => enrollInFeature(flag, next)}
    />
  );
}

export function ExperimentalPage({ signedIn }: { signedIn: boolean }): React.JSX.Element {
  const { data: features = [], isLoading, isError } = useEarlyAccessFeatures();

  if (!signedIn) {
    return (
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {SIGNED_OUT_WORDS}
      </Text>
    );
  }

  if (isLoading) {
    return (
      <SettingsRowsSkeleton label={loadingWords("your experiments")} rows={EXPERIMENTS_SKELETON} />
    );
  }

  if (features.length === 0) {
    return (
      <EmptyState icon={<FlaskConicalIcon />}>
        {isError ? EXPERIMENTAL_WORDS.READ_FAILED : EXPERIMENTAL_WORDS.NO_EXPERIMENTS}
      </EmptyState>
    );
  }

  return (
    <SettingsSection {...settingsSectionHead(SECTION.EXPERIMENTS_ACCOUNT)}>
      {featuresByName(features).map((feature) =>
        feature.flagKey === null ? null : (
          <FeatureRow key={feature.flagKey} feature={feature} flag={feature.flagKey} />
        ),
      )}
    </SettingsSection>
  );
}
