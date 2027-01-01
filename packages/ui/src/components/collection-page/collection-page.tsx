import { Predicate } from "effect";
import { type ReactNode, type Ref, useCallback, useRef, useState } from "react";
import { said } from "../../said.js";
import { KEPT_SCROLL, usePlaceKept } from "../../scroll-kept.js";
import { type ListNewAbove, NewAboveFrame } from "../new-above/new-above.js";
import { type HeadedByToolbar, PAGE_WIDTH, type PageWidth } from "../page-frame/page-frame.js";
import { type PageScroll, PageScrollContext } from "../page-frame/page-scroll.js";
import { SKELETON_KIND, Skeleton, SkeletonRegion } from "../skeleton/skeleton.js";

export const COLLECTION_STATE = {
  LOADING: "loading",
  KEPT: "kept",
  EMPTY: "empty",
  ERROR: "error",
  READY: "ready",
} as const;

export type CollectionState = (typeof COLLECTION_STATE)[keyof typeof COLLECTION_STATE];

export const COLLECTION_FILTERS_LOOK = {
  INLINE: "inline",
  BANDED: "banded",
} as const;

export type CollectionFiltersLook =
  (typeof COLLECTION_FILTERS_LOOK)[keyof typeof COLLECTION_FILTERS_LOOK];

const LOADING_ROWS = 4;

const COLUMN_CLASS = "box-border w-full mx-auto px-collection-page-inset";

const WIDTH_CLASS = {
  [PAGE_WIDTH.MEASURE]: {
    measure: "max-w-collection-page",
    content: "flex-[1_0_auto] pb-collection-page-inset",
    scroll: "overflow-x-hidden",
  },
  [PAGE_WIDTH.FULL]: {
    measure: "max-w-none",
    content:
      "flex-[1_1_0] min-h-0 after:flex-none after:h-collection-page-inset after:content-['']",
    scroll: "overflow-x-auto",
  },
} as const satisfies Record<PageWidth, { measure: string; content: string; scroll: string }>;

const TOOLBAR_TOP_CLASS = {
  [COLLECTION_FILTERS_LOOK.INLINE]: "flex-none box-border pb-section-gap",
  [COLLECTION_FILTERS_LOOK.BANDED]: "flex-none box-border py-ui-8 border-0 border-b border-border",
} as const satisfies Record<CollectionFiltersLook, string>;

const NOTICE_CLASS = "flex flex-1 flex-col items-center text-center";

function CollectionPageRowsSkeleton(): React.JSX.Element {
  return (
    <div className="ui-collection-page-skeleton">
      {Array.from({ length: LOADING_ROWS }, (_, row) => (
        <div key={row} className="ui-collection-page-skeleton-row">
          <span className="ui-collection-page-skeleton-title">
            <Skeleton kind={SKELETON_KIND.LINE} width="40%" />
          </span>
          <span className="ui-collection-page-skeleton-description">
            <Skeleton kind={SKELETON_KIND.LINE} width="65%" />
          </span>
        </div>
      ))}
    </div>
  );
}

function CollectionPageSkeleton({
  label,
  skeleton,
}: {
  label: string;
  skeleton: ReactNode;
}): React.JSX.Element {
  return (
    <SkeletonRegion label={label}>{skeleton ?? <CollectionPageRowsSkeleton />}</SkeletonRegion>
  );
}

export function CollectionPage({
  filters,
  filtersLook = COLLECTION_FILTERS_LOOK.INLINE,
  intro,
  state,
  loadingLabel,
  skeleton,
  empty,
  error,
  children,
  scrollRef,
  scrollSurface,
  newAbove,
  subject,
  label,
  toolbar,
  width = PAGE_WIDTH.MEASURE,
}: HeadedByToolbar & {
  width?: PageWidth;
  filters?: ReactNode;
  filtersLook?: CollectionFiltersLook;
  intro?: ReactNode;
  state: CollectionState;
  loadingLabel: string;
  skeleton?: ReactNode;
  empty?: ReactNode;
  error?: ReactNode;
  children?: ReactNode;
  scrollRef?: Ref<HTMLDivElement>;
  scrollSurface?: string | undefined;
  newAbove?: ListNewAbove | undefined;
  subject?: string | undefined;
}): React.JSX.Element {
  const scroll = useRef<HTMLDivElement | null>(null);

  const holdScroll = useCallback(
    (element: HTMLDivElement | null) => {
      scroll.current = element;

      if (Predicate.isFunction(scrollRef)) scrollRef(element);
      else if (scrollRef !== undefined && scrollRef !== null) scrollRef.current = element;
    },
    [scrollRef],
  );

  usePlaceKept(scroll, KEPT_SCROLL.COLLECTION, subject);
  const content = useRef<HTMLDivElement>(null);
  const [pageScroll] = useState((): PageScroll => ({ scroller: scroll, shiftedBy: content }));

  const sized = WIDTH_CLASS[width];

  const filterLine = said(filters) ? (
    <div
      className={`ui-collection-page-filters ${COLUMN_CLASS} ${sized.measure} flex-wrap items-center gap-control-gap pt-0`}
    >
      {filters}
    </div>
  ) : null;

  const toolbarGap =
    filterLine === null
      ? "pt-section-gap"
      : filtersLook === COLLECTION_FILTERS_LOOK.BANDED
        ? "pt-ui-8"
        : "";

  return (
    <section
      className="ui-collection-page @container flex flex-1 flex-col min-w-0 h-full min-h-0 text-foreground font-ui text-body"
      data-width={width}
      aria-label={label}
    >
      {toolbar}
      {filterLine === null ? null : (
        <div className={`ui-collection-page-top ${TOOLBAR_TOP_CLASS[filtersLook]}`}>
          {filterLine}
        </div>
      )}
      <NewAboveFrame scroller={scroll} newAbove={newAbove}>
        <div
          className={`ui-collection-page-scroll flex flex-1 flex-col min-h-0 ${sized.scroll} overflow-y-auto overscroll-contain scrollbar-gutter-stable`}
          ref={holdScroll}
          data-scroll-surface={scrollSurface}
        >
          <div
            ref={content}
            className={`ui-collection-page-content ${COLUMN_CLASS} ${sized.measure} flex flex-col ${sized.content} ${toolbarGap}`}
          >
            {intro}
            {state === COLLECTION_STATE.LOADING ? (
              <CollectionPageSkeleton label={loadingLabel} skeleton={skeleton} />
            ) : null}
            {state === COLLECTION_STATE.EMPTY ? (
              <div className={`ui-collection-page-notice ${NOTICE_CLASS}`}>{empty}</div>
            ) : null}
            {state === COLLECTION_STATE.ERROR ? (
              <div className={`ui-collection-page-notice ${NOTICE_CLASS}`}>{error}</div>
            ) : null}
            {state === COLLECTION_STATE.READY ? (
              <PageScrollContext value={pageScroll}>{children}</PageScrollContext>
            ) : null}
          </div>
        </div>
      </NewAboveFrame>
    </section>
  );
}
