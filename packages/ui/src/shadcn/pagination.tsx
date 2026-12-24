import type * as React from "react";
import { cn } from "../cn.js";

export const PAGINATION_ITEM =
  "ui-pagination-item box-border inline-flex h-pagination-item min-w-pagination-item items-center justify-center rounded-control border border-transparent px-pagination-item-inset font-mono text-caption tabular-nums text-muted-foreground no-underline whitespace-nowrap transition-[background-color,color] duration-(--ui-duration-hover) ease-plain [@media(hover:hover)]:[a&:hover]:bg-muted [@media(hover:hover)]:[a&:hover]:text-foreground [a&:active]:bg-muted [a&:active]:text-foreground aria-[current=page]:border-border aria-[current=page]:bg-muted aria-[current=page]:font-emphasis aria-[current=page]:text-foreground data-[idle=true]:cursor-default data-[idle=true]:select-none data-[idle=true]:opacity-disabled";

function Pagination({ className, ...props }: React.ComponentProps<"nav">) {
  return (
    <nav
      data-slot="pagination"
      className={cn(
        "ui-pagination items-center data-[numbered=true]:grid data-[numbered=true]:w-fit data-[numbered=true]:auto-cols-[minmax(0,1fr)] data-[numbered=true]:grid-flow-col data-[numbered=true]:gap-pagination-gap max-[360px]:data-[numbered=true]:*:min-w-0 not-data-[numbered=true]:flex not-data-[numbered=true]:justify-between not-data-[numbered=true]:gap-pagination-steps-gap",
        className,
      )}
      {...props}
    />
  );
}

function PaginationEllipsis({ ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="pagination-ellipsis"
      data-idle="true"
      aria-hidden="true"
      className={PAGINATION_ITEM}
      {...props}
    />
  );
}

export { Pagination, PaginationEllipsis };
