import { SKELETON_KIND, Skeleton, SkeletonRegion } from "../skeleton/skeleton.js";
import { PDF_PAGE_RATIO, PdfColumn, PdfSheet } from "./pdf-sheet.js";

const OPENING_LABEL = "Opening PDF";

export function PdfPagesSkeleton({ label }: { label: string }): React.JSX.Element {
  return (
    <PdfColumn label={label}>
      <SkeletonRegion label={OPENING_LABEL}>
        <PdfSheet ratio={PDF_PAGE_RATIO}>
          <Skeleton kind={SKELETON_KIND.BLOCK} />
        </PdfSheet>
      </SkeletonRegion>
    </PdfColumn>
  );
}
