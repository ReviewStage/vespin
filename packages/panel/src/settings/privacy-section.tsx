import { LINK_PAGE } from "@repo/features/link-home";
import { ACT_KIND } from "@repo/host/acts";
import {
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingsRowsInput,
} from "@repo/settings";
import {
  BUTTON_VARIANT,
  Button,
  SettingsRow,
  SettingsSection,
  TEXT_LINK_LOOK,
  TextLink,
} from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { pressMutation } from "../act-mutations.js";
import { appPlatform } from "../app-platform.js";
import { linkPressOf } from "../tasks/use-open-link.js";
import {
  selectSupportAccessInputs,
  supportAccessStanding,
  useAppStateSlice,
} from "../use-app-state.js";
import { SchemaSettingRows } from "./schema-rows.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import type { SettingsWrites } from "./writes.js";

function SupportAccessRow(): React.JSX.Element {
  const inputs = useAppStateSlice(selectSupportAccessInputs);
  const standing = inputs === undefined ? undefined : supportAccessStanding(inputs, Date.now());

  const supportAccess = useMutation(pressMutation(ACT_KIND.ACCOUNT_SUPPORT_ACCESS));
  const granted = standing?.granted === true;

  const press = {
    busy: supportAccess.isPending,
    onPress: () => supportAccess.mutate({ grant: !granted }),
  };

  return (
    <SettingsRow label="Support access" description={standing?.words}>
      {() =>
        granted ? (
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            busy={press.busy}
            busyLabel="Revoking"
            onClick={press.onPress}
          >
            Revoke
          </Button>
        ) : standing?.grantable === true ? (
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            busy={press.busy}
            busyLabel="Granting"
            onClick={press.onPress}
          >
            Grant for 7 days
          </Button>
        ) : null
      }
    </SettingsRow>
  );
}

export function PrivacySection({
  view,
  writes,
}: {
  view: SettingsRowsInput;
  writes: SettingsWrites;
}): React.JSX.Element {
  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.PRIVACY)}
      caption={
        <TextLink
          href={LINK_PAGE.PRIVACY}
          look={TEXT_LINK_LOOK.UNDERLINED}
          external
          newTab
          onClick={linkPressOf((href) => appPlatform().openWeb(href), LINK_PAGE.PRIVACY)}
        >
          Privacy policy
        </TextLink>
      }
    >
      <SchemaSettingRows
        page={SCHEMA_SETTINGS_PAGE.ACCOUNT}
        section={SETTING_SECTION.PRIVACY}
        view={view}
      />
      <SupportAccessRow />
    </SettingsSection>
  );
}
