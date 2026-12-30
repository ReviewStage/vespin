import { lazy } from "react";
import { LANDED_FAILURE, LazyBoundary } from "../components/lazy-boundary/lazy-boundary.js";
import { SKELETON_KIND, Skeleton } from "../components/skeleton/skeleton.js";
import type { ChartConfig } from "./chart.js";

interface DailySeries {
  readonly key: string;
  readonly fill: string;
}

interface DailyAxis {
  readonly width: number;
  readonly allowDecimals?: boolean;
  readonly tickFormatter?: (value: number) => string;
}

export interface DailyBarsProps<Day extends { readonly day: string }> {
  config: ChartConfig;
  data: readonly Day[];
  series: readonly DailySeries[];
  stack?: string | undefined;
  axis: DailyAxis;
  height: string;
  radius: [number, number, number, number];
  generatedAt: number;
  today?: string | undefined;
  dayText: (day: string, partialDay: string | undefined) => string;
  valueFormatter?: ((value: number) => string) | undefined;
  onOpenDay?: ((day: string) => void) | undefined;
}

let landed = false;

const LazyDrawn = lazy(() =>
  import("./daily-bars-drawn.js").then((drawn) => {
    landed = true;

    return { default: drawn.DailyBarsDrawn };
  }),
);

function DailyBarsSkeleton({ height }: { height: string }): React.JSX.Element {
  return (
    <div style={{ height }}>
      <Skeleton kind={SKELETON_KIND.BLOCK} />
    </div>
  );
}

export function DailyBars<Day extends { readonly day: string }>(
  props: DailyBarsProps<Day>,
): React.JSX.Element {
  return (
    <LazyBoundary
      fallback={<DailyBarsSkeleton height={props.height} />}
      loaded={() => landed}
      landedFailure={LANDED_FAILURE.PASSED_UP}
    >
      <LazyDrawn {...props} />
    </LazyBoundary>
  );
}
