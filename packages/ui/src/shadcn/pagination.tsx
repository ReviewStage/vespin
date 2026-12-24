import type * as React from "react";
import { cn } from "../cn.js";

const PAGINATION_ITEM =
  "ui-pagination-item box-border inline-flex h-pagination-item pointer-coarse:h-pagination-item-touch items-center justify-center rounded-control text-inherit no-underline whitespace-nowrap select-none transition-[background-color,color] duration-(--ui-duration-hover) ease-plain";

export const PAGINATION_NUMBER = `${PAGINATION_ITEM} min-w-pagination-number pointer-coarse:min-w-pagination-number-touch px-pagination-item-inset [@media(hover:hover)]:[a&:hover]:bg-muted [@media(hover:hover)]:[a&:hover]:text-foreground [a&:active]:bg-muted [a&:active]:text-foreground aria-[current=page]:cursor-default aria-[current=page]:bg-fill-strong aria-[current=page]:font-label aria-[current=page]:text-foreground`;

export const PAGINATION_STEP = `${PAGINATION_ITEM} min-w-pagination-item pointer-coarse:min-w-pagination-item-touch gap-pagination-gap [&>svg]:size-ui-16 border border-solid border-border bg-surface text-soft-foreground shadow-card-soft data-[worded=true]:px-pagination-item-inset [@media(hover:hover)]:[a&:hover]:bg-chip-hover [@media(hover:hover)]:[a&:hover]:text-foreground [a&:active]:bg-chip-hover [a&:active]:text-foreground data-[idle=true]:cursor-default data-[idle=true]:opacity-disabled data-[idle=true]:shadow-none`;

function Pagination({ className, ...props }: React.ComponentProps<"nav">) {
  return (
    <nav
      data-slot="pagination"
      className={cn(
        "ui-pagination @container/ui-pagination w-full min-w-0 font-ui text-label font-text tabular-nums text-pagination-ink [--ui-pagination-digits:1] data-[digits=2]:[--ui-pagination-digits:2] data-[digits=3]:[--ui-pagination-digits:3] data-[digits=4]:[--ui-pagination-digits:4]",
        className,
      )}
      {...props}
    />
  );
}

function PaginationRow({ ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="pagination-row"
      className="flex flex-wrap items-center justify-between gap-x-pagination-steps-gap gap-y-pagination-item-inset"
      {...props}
    />
  );
}

function PaginationList({ ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="pagination-list"
      className="m-0 ms-auto flex list-none items-center gap-pagination-gap p-0"
      {...props}
    />
  );
}

function PaginationSlot({ ...props }: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="pagination-slot"
      className="flex @max-pagination-strip/ui-pagination:hidden"
      {...props}
    />
  );
}

function PaginationEllipsis({ ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="pagination-ellipsis"
      className={`${PAGINATION_NUMBER} cursor-default text-soft-foreground opacity-disabled`}
      {...props}
    />
  );
}

export { Pagination, PaginationEllipsis, PaginationList, PaginationRow, PaginationSlot };
