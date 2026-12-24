import { GAP, Pagination, PaginationSteps, Stack } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const ROWS = 1284;
const PAGE_SIZES = [10, 20, 50];

function pageHref(page: number): string {
  return `#page-${page}`;
}

function Pages({ page, pageCount }: { page: number; pageCount: number }): React.JSX.Element {
  return (
    <Pagination
      aria-label={`Pages, at ${page} of ${pageCount}`}
      page={page}
      pageCount={pageCount}
      pageHref={pageHref}
    />
  );
}

function Rows(): React.JSX.Element {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  return (
    <Pagination
      aria-label="Rows"
      page={page}
      onPageChange={setPage}
      total={ROWS}
      pageSize={pageSize}
      pageSizes={PAGE_SIZES}
      onPageSizeChange={setPageSize}
    />
  );
}

function Paginations(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="pagination-few" title="A few pages, all shown">
        <Pages page={2} pageCount={4} />
      </CatalogSection>
      <CatalogSection id="pagination-long" title="A long run, at its start, middle, and end">
        <Stack gap={GAP.CONTROL}>
          <Pages page={1} pageCount={21} />
          <Pages page={10} pageCount={21} />
          <Pages page={21} pageCount={21} />
        </Stack>
      </CatalogSection>
      <CatalogSection id="pagination-rows" title="Rows, with a choice of how many">
        <Rows />
      </CatalogSection>
      <CatalogSection id="pagination-states" title="Compact, and while rows load">
        <Stack gap={GAP.CONTROL}>
          <Pagination aria-label="Compact" page={2} total={ROWS} pageHref={pageHref} compact />
          <Pagination aria-label="Loading" page={2} total={ROWS} pageHref={pageHref} disabled />
        </Stack>
      </CatalogSection>
      <CatalogSection id="pagination-steps" title="Steps that say where they go">
        <Stack gap={GAP.CONTROL}>
          <PaginationSteps
            label="Releases"
            previous={{ href: "#v1-5-0", label: "Newer release, v1.5.0", text: "v1.5.0" }}
            next={{ href: "#v1-3-0", label: "Older release, v1.3.0", text: "v1.3.0" }}
          />
          <PaginationSteps
            label="Releases at the newest"
            previous={undefined}
            next={{ href: "#v1-3-0", label: "Older release, v1.3.0", text: "v1.3.0" }}
          />
        </Stack>
      </CatalogSection>
    </>
  );
}

export const PAGINATION_EXAMPLE: Example = {
  id: "pagination",
  title: "Pagination",
  Render: Paginations,
};
