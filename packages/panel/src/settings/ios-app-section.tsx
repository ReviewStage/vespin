import { IOS_TESTFLIGHT_URL } from "@repo/features/ios-testflight";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  OutsideLink,
  SETTINGS_ROW_CONTROLS,
  SettingsActionRow,
  SettingsRow,
  SettingsSection,
  usePhoneSettingsRows,
} from "@repo/ui";
import { IosAppQrCode } from "../ios-app-qr-code.js";
import { useOpenLink } from "../tasks/use-open-link.js";

export function IosAppSection(): React.JSX.Element {
  const openLink = useOpenLink();
  const phone = usePhoneSettingsRows();
  const label = `${PRODUCT_NAME} for iOS`;

  return (
    <SettingsSection>
      <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.IOS_APP)}>
        {phone ? (
          <SettingsActionRow
            label={label}
            description="TestFlight"
            external
            onPress={() => openLink(IOS_TESTFLIGHT_URL)}
          />
        ) : (
          <SettingsRow
            label={label}
            description={
              <OutsideLink href={IOS_TESTFLIGHT_URL} open={openLink}>
                TestFlight
              </OutsideLink>
            }
            controls={SETTINGS_ROW_CONTROLS.BESIDE}
          >
            {() => <IosAppQrCode />}
          </SettingsRow>
        )}
      </div>
    </SettingsSection>
  );
}
