import { QrCode } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function QrCodes(): React.JSX.Element {
  return (
    <CatalogSection id="qr-code" title="A link to scan">
      <QrCode value="https://example.com/join/sample" label="Sample QR code" />
    </CatalogSection>
  );
}

export const QR_CODES_EXAMPLE: Example = {
  id: "qr-codes",
  title: "QR codes",
  Render: QrCodes,
};
