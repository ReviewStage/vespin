import {
  AlertIcon,
  BlockedMark,
  DeveloperMark,
  DraftMark,
  NotDeliveredMark,
  PrivateMark,
  ROW_MARK,
  RowMark,
  Tooltip,
  UnreadMark,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function RowMarks(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="row-mark-failed" title="Failed">
        <div className="catalog-frame">
          <Tooltip label="Failed">
            <RowMark kind={ROW_MARK.FAILED} label="Failed" glyph={<AlertIcon />} />
          </Tooltip>
        </div>
      </CatalogSection>
      <CatalogSection id="row-mark-draft" title="Draft">
        <div className="catalog-frame">
          <DraftMark />
        </div>
      </CatalogSection>
      <CatalogSection id="row-mark-not-delivered" title="Not delivered">
        <div className="catalog-frame">
          <NotDeliveredMark />
        </div>
      </CatalogSection>
      <CatalogSection id="row-mark-blocked" title="Blocked">
        <div className="catalog-frame">
          <BlockedMark />
        </div>
      </CatalogSection>
      <CatalogSection id="row-mark-developer" title="Developer">
        <div className="catalog-frame">
          <DeveloperMark />
        </div>
      </CatalogSection>
      <CatalogSection id="row-mark-private" title="Limited access">
        <div className="catalog-frame">
          <PrivateMark label="Only you" />
        </div>
      </CatalogSection>
      <CatalogSection id="row-mark-unread" title="Unread, and read">
        <div className="catalog-frame flex gap-ui-12">
          <UnreadMark unread />
          <UnreadMark unread={false} />
        </div>
      </CatalogSection>
    </>
  );
}

export const ROW_MARKS_EXAMPLE: Example = {
  id: "row-marks",
  title: "Row marks",
  Render: RowMarks,
};
