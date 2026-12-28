import {
  INTEGRATION_NAME,
  INTEGRATION_PURPOSE,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import {
  ActionRow,
  ConnectionRow,
  footerToneOf,
  INTEGRATION_MARK_ASSET,
  ListSection,
} from "@repo/ui-native";

export interface AppAct {
  readonly label: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
}

export function AppHeadSection({
  provider,
  act,
  refusal,
}: {
  readonly provider: IntegrationProvider;
  readonly act: AppAct | undefined;
  readonly refusal: string | undefined;
}) {
  return (
    <ListSection footer={refusal} footerTone={footerToneOf(refusal)}>
      <ConnectionRow
        name={INTEGRATION_NAME[provider]}
        mark={INTEGRATION_MARK_ASSET[provider]}
        lines={[{ text: INTEGRATION_PURPOSE[provider] }]}
      />
      {act === undefined ? null : (
        <ActionRow label={act.label} disabled={act.disabled} onPress={act.onPress} />
      )}
    </ListSection>
  );
}
