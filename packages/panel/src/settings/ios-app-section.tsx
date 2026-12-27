import { IOS_TESTFLIGHT_URL } from "@repo/features/ios-testflight";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import {
  BUTTON_VARIANT,
  ButtonLink,
  ExternalIcon,
  QrCode,
  SettingsRow,
  SettingsRowAction,
  SettingsSection,
} from "@repo/ui";
import { linkPressOf, useOpenLink } from "../tasks/use-open-link.js";

export function IosAppSection(): React.JSX.Element {
  const openLink = useOpenLink();

  return (
    <SettingsSection>
      <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.IOS_APP)}>
        <SettingsRow
          leading={<QrCode value={IOS_TESTFLIGHT_URL} label="TestFlight QR code" />}
          label={`${PRODUCT_NAME} for iOS`}
          description={
            <>
              TestFlight
              <SettingsRowAction>
                <ButtonLink
                  variant={BUTTON_VARIANT.OUTLINE}
                  icon={<ExternalIcon />}
                  href={IOS_TESTFLIGHT_URL}
                  onClick={linkPressOf(openLink, IOS_TESTFLIGHT_URL)}
                >
                  Open TestFlight
                </ButtonLink>
              </SettingsRowAction>
            </>
          }
        />
      </div>
    </SettingsSection>
  );
}
