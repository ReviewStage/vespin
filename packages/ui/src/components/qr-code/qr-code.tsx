import { QRCodeSVG } from "qrcode.react";

const QUIET_ZONE_MODULES = 4;

const SIZE_PX = 112;

export function QrCode({ value, label }: { value: string; label: string }): React.JSX.Element {
  return (
    <QRCodeSVG
      className="ui-qr-code block flex-none rounded-control"
      value={value}
      title={label}
      size={SIZE_PX}
      level="M"
      marginSize={QUIET_ZONE_MODULES}
      bgColor="#ffffff"
      fgColor="#000000"
    />
  );
}
