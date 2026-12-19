import { LINK_PAGE } from "@repo/features/link-home";
import { ACT_KIND } from "@repo/host/acts";
import {
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingsRowsInput,
} from "@repo/settings";
import { SettingsSection, TEXT_LINK_LOOK, TextLink } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { actMutation } from "../act-mutations.js";
import { appPlatform } from "../app-platform.js";
import { linkPressOf } from "../tasks/use-open-link.js";
import {
  selectSupportAccessInputs,
  supportAccessStanding,
  useAppStateSlice,
} from "../use-app-state.js";
import { rowWrite } from "./row-write.js";
import { SchemaSettingRows } from "./schema-rows.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SwitchRow } from "./switch-row.js";
import type { SettingsWrites } from "./writes.js";

function SupportAccessRow(): React.JSX.Element {
  const inputs = useAppStateSlice(selectSupportAccessInputs);
  const standing = inputs === undefined ? undefined : supportAccessStanding(inputs, Date.now());
  const mutation = useMutation(actMutation(ACT_KIND.ACCOUNT_SUPPORT_ACCESS));
  const granted = standing?.granted === true;

  return (
    <SwitchRow
      label="Support access"
      labelReplayUnmasked
      detail={standing?.words}
      checked={granted}
      disabled={mutation.isPending || (!granted && standing?.grantable !== true)}
      write={rowWrite(mutation, {
        ask: (grant: boolean) => ({ grant }),
        refused: () => undefined,
        drawn: (asked) => asked.grant,
      })}
    />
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
