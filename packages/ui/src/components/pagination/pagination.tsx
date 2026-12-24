import { cssCustomProperties } from "../../css.js";
import { ChevronLeftIcon, ChevronRightIcon } from "../../icons/icons.js";
import {
  PAGINATION_NUMBER,
  PAGINATION_STEP,
  PaginationEllipsis,
  PaginationList,
  Pagination as PaginationNav,
  PaginationRow,
  PaginationSlot,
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
  const arrow = rel === "prev" ? <ChevronLeftIcon /> : <ChevronRightIcon />;

  if (step === undefined) {
    return (
      <span className={PAGINATION_STEP} data-idle="true" aria-hidden="true">
        {arrow}
      </span>
    );
  }

  return (
    <a
      className={PAGINATION_STEP}
      href={step.href}
      rel={rel}
      aria-label={step.label}
      data-worded={step.text === undefined ? undefined : "true"}
    >
      {rel === "prev" ? arrow : null}
      {step.text}
      {rel === "next" ? arrow : null}
    </a>
  );
}

function PageSlot({
  slot,
  pages,
}: {
  slot: number | ElisionSide;
  pages: PaginationPages;
}): React.JSX.Element {
  if (slot === ELISION_SIDE.BEFORE || slot === ELISION_SIDE.AFTER) {
    return (
      <PaginationSlot aria-hidden="true">
        <PaginationEllipsis>…</PaginationEllipsis>
      </PaginationSlot>
    );
  }

  return (
    <PaginationSlot>
      {slot === pages.current ? (
        <span className={PAGINATION_NUMBER} aria-current="page">
          {slot}
        </span>
      ) : (
        <a className={PAGINATION_NUMBER} href={pages.href(slot)}>
          {slot}
        </a>
      )}
    </PaginationSlot>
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
  if (pages === undefined) {
    return (
      <PaginationNav aria-label={label}>
        <PaginationRow>
          <Step step={previous} rel="prev" />
          <Step step={next} rel="next" />
        </PaginationRow>
      </PaginationNav>
    );
  }

  if (pages.count < 2) return null;

  return (
    <PaginationNav
      aria-label={label}
      style={cssCustomProperties({ "--ui-pagination-digits": String(pages.count).length })}
    >
      <PaginationRow>
        <span className="whitespace-nowrap">
          Page {pages.current} <span className="text-soft-foreground">of</span> {pages.count}
        </span>
        <PaginationList>
          <li className="flex">
            <Step step={previous} rel="prev" />
          </li>
          {pageSlots(pages.current, pages.count).map((slot) => (
            <PageSlot key={slot} slot={slot} pages={pages} />
          ))}
          <li className="flex">
            <Step step={next} rel="next" />
          </li>
        </PaginationList>
      </PaginationRow>
    </PaginationNav>
  );
}
