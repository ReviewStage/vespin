import { IOS_TESTFLIGHT_URL } from "@repo/features/ios-testflight";
import { QrCode } from "@repo/ui";

export function IosAppQrCode(): React.JSX.Element {
  return <QrCode value={IOS_TESTFLIGHT_URL} label="TestFlight QR code" />;
}
