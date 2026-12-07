import { BUTTON_SIZE, GAP, Inline, MacDownloadLink } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function MacDownloadLinks(): React.JSX.Element {
  return (
    <CatalogSection id="mac-download-link-sizes" title="On a page, and in a row">
      <Inline gap={GAP.CONTROL}>
        <MacDownloadLink />
        <MacDownloadLink size={BUTTON_SIZE.COMPACT} />
      </Inline>
    </CatalogSection>
  );
}

export const MAC_DOWNLOAD_LINK_EXAMPLE: Example = {
  id: "mac-download-link",
  title: "Mac download link",
  Render: MacDownloadLinks,
};
