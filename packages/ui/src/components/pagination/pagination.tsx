import {
  PAGINATION_ITEM,
  PaginationEllipsis,
  Pagination as PaginationRow,
} from "../../shadcn/pagination.js";

const PAGINATION_SLOTS = 7;
const PAGINATION_EDGE_RUN = PAGINATION_SLOTS - 2;
const PAGINATION_EDGE_REACH = PAGINATION_EDGE_RUN - 1;

const ELISION_SIDE = {
  BEFORE: "before",
  AFTER: "after",
} as const;

type ElisionSide = (typeof ELISION_SIDE)[keyof typeof ELISION_SIDE];

export interface PaginationStep {
  readonly href: string;
  readonly label: string;
  readonly text?: string | undefined;
}

export interface PaginationPages {
  readonly current: number;
  readonly count: number;
  readonly href: (page: number) => string;
}

function pageRun(from: number, to: number): readonly number[] {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

function pageSlots(current: number, count: number): readonly (number | ElisionSide)[] {
  if (count <= PAGINATION_SLOTS) return pageRun(1, count);

  if (current <= PAGINATION_EDGE_REACH) {
    return [...pageRun(1, PAGINATION_EDGE_RUN), ELISION_SIDE.AFTER, count];
  }

  if (current > count - PAGINATION_EDGE_REACH) {
    return [1, ELISION_SIDE.BEFORE, ...pageRun(count - PAGINATION_EDGE_RUN + 1, count)];
  }

  return [1, ELISION_SIDE.BEFORE, ...pageRun(current - 1, current + 1), ELISION_SIDE.AFTER, count];
}

function Step({
  step,
  rel,
}: {
  step: PaginationStep | undefined;
  rel: "prev" | "next";
}): React.JSX.Element {
  const arrow = rel === "prev" ? "←" : "→";

  if (step === undefined) {
    return (
      <span className={PAGINATION_ITEM} data-idle="true" aria-hidden="true">
        {arrow}
      </span>
    );
  }

  let words = arrow;

  if (step.text !== undefined)
    words = rel === "prev" ? `${arrow} ${step.text}` : `${step.text} ${arrow}`;

  return (
    <a className={PAGINATION_ITEM} href={step.href} rel={rel} aria-label={step.label}>
      {words}
    </a>
  );
}

export function Pagination({
  label,
  previous,
  next,
  pages,
}: {
  label: string;
  previous: PaginationStep | undefined;
  next: PaginationStep | undefined;
  pages?: PaginationPages | undefined;
}): React.JSX.Element | null {
  if (pages !== undefined && pages.count < 2) return null;

  return (
    <PaginationRow aria-label={label} data-numbered={pages ? "true" : undefined}>
      <Step step={previous} rel="prev" />
      {pages
        ? pageSlots(pages.current, pages.count).map((number) => {
            if (number === ELISION_SIDE.BEFORE || number === ELISION_SIDE.AFTER) {
              return <PaginationEllipsis key={number}>…</PaginationEllipsis>;
            }

            if (number === pages.current) {
              return (
                <span key={number} className={PAGINATION_ITEM} aria-current="page">
                  {number}
                </span>
              );
            }

            return (
              <a key={number} className={PAGINATION_ITEM} href={pages.href(number)}>
                {number}
              </a>
            );
          })
        : null}
      <Step step={next} rel="next" />
    </PaginationRow>
  );
}
