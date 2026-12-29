import { INTEGRATION_PURPOSE, type IntegrationProvider } from "@repo/features/integration-wire";
import {
  ActionRow,
  AppPurposeRow,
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
      <AppPurposeRow
        mark={INTEGRATION_MARK_ASSET[provider]}
        purpose={INTEGRATION_PURPOSE[provider]}
      />
      {act === undefined ? null : (
        <ActionRow label={act.label} disabled={act.disabled} onPress={act.onPress} />
      )}
    </ListSection>
  );
}
