import type { PointerEventHandler, ReactNode } from "react";
import { cn } from "../../cn.js";
import { GLYPH } from "../../icons/glyph-registry.js";
import { OneLine } from "../one-line/one-line.js";

export const SECTION_ORDER_HANDLE = "[data-section-order-handle]";

export interface OrderedSection {
  readonly key: string;
  readonly mark: ReactNode;
  readonly title: string;
  readonly body: ReactNode;
}

const LIST =
  "ui-ordered-sections m-0 flex list-none flex-col gap-ui-12 select-none p-0 data-[dragging=true]:cursor-grabbing";

const ITEM =
  "flex flex-col gap-ui-6 not-first:border-t not-first:border-border not-first:pt-ui-12 transition-transform duration-(--ui-duration-fast) ease-(--ui-spring-fast) data-[dragging=true]:opacity-40 data-[lifted=true]:-m-ui-8 data-[lifted=true]:p-ui-8";

const HEAD = "flex items-center gap-ui-8";

export function OrderedSections({
  label,
  sections,
  onPointerDown,
}: {
  label: string;
  sections: readonly OrderedSection[];
  onPointerDown?: PointerEventHandler<HTMLElement> | undefined;
}): React.JSX.Element {
  const movable = onPointerDown !== undefined && sections.length > 1;

  return (
    <ol className={LIST} aria-label={label} onPointerDown={movable ? onPointerDown : undefined}>
      {sections.map(({ key, mark, title, body }) => (
        <li key={key} className={ITEM}>
          <div
            className={cn(HEAD, movable && "cursor-grab touch-none")}
            data-section-order-handle={movable ? "" : undefined}
          >
            {movable ? (
              <span className="flex flex-none text-muted-foreground [&>svg]:size-ui-12" aria-hidden>
                <GLYPH.DRAG_HANDLE />
              </span>
            ) : null}
            <span className="flex min-w-0 flex-1 items-center gap-ui-6">
              <span className="flex flex-none [&>svg]:size-control-icon" aria-hidden>
                {mark}
              </span>
              <OneLine className="min-w-0 flex-1 font-ui-semibold">{title}</OneLine>
            </span>
          </div>
          <div className={cn("flex flex-col", movable && "ps-ui-20")}>{body}</div>
        </li>
      ))}
    </ol>
  );
}
