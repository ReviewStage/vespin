import {
  PRODUCT_EVENT,
  PRODUCT_SURFACE,
  type ProductEvent,
  type ProductEventPropertiesFor,
} from "@repo/features/analytics";
import { type ShownFailureReport, shownFailureCode } from "@repo/features/shown-failure";
import type { ErrorBoundaryProps } from "expo-router";
import { useEffect, useLayoutEffect } from "react";

type FailedSurface =
  | typeof PRODUCT_SURFACE.SCREEN
  | typeof PRODUCT_SURFACE.APP
  | typeof PRODUCT_SURFACE.HOST;

interface FailureCountSeams {
  readonly capture: (event: ProductEvent) => void;
  readonly context: () => Pick<
    ProductEventPropertiesFor<typeof PRODUCT_EVENT.FAILURE_SHOWN>,
    "screen" | "app_build"
  >;
}

interface HostStartCounts {
  readonly failed: () => void;
  readonly retried: () => void;
  readonly opened: () => void;
}

export interface FailureCounts {
  readonly boundaryShown: (surface: FailedSurface) => void;
  readonly boundaryRetried: (surface: FailedSurface, recovered: boolean) => void;
  readonly hostStarts: () => HostStartCounts;
  readonly failureShown: (report: ShownFailureReport) => void;
}

export function failureCountsOver({ capture, context }: FailureCountSeams): FailureCounts {
  const boundaryShown = (surface: FailedSurface) =>
    capture({
      name: PRODUCT_EVENT.APP_ERROR_BOUNDARY,
      at: Date.now(),
      properties: { surface, recovered: false, ...context() },
    });

  const boundaryRetried = (surface: FailedSurface, recovered: boolean) =>
    capture({
      name: PRODUCT_EVENT.APP_ERROR_RETRY,
      at: Date.now(),
      properties: { surface, recovered, ...context() },
    });

  const hostStarts = (): HostStartCounts => {
    let retrying = false;

    const retryEnded = (recovered: boolean) => {
      if (!retrying) return;
      retrying = false;
      boundaryRetried(PRODUCT_SURFACE.HOST, recovered);
    };

    return {
      failed: () => {
        retryEnded(false);
        boundaryShown(PRODUCT_SURFACE.HOST);
      },
      retried: () => {
        retrying = true;
      },
      opened: () => retryEnded(true),
    };
  };

  return {
    boundaryShown,
    boundaryRetried,
    hostStarts,
    failureShown: (report) =>
      capture({
        name: PRODUCT_EVENT.FAILURE_SHOWN,
        at: Date.now(),
        properties: {
          failure_surface: report.surface,
          failure_kind: report.kind,
          failure_code: shownFailureCode(report),
          ...context(),
        },
      }),
  };
}

const boundariesFailing = new WeakSet<ErrorBoundaryProps["retry"]>();

export function useCountedBoundary(
  counts: FailureCounts,
  surface: FailedSurface,
  { error, retry }: ErrorBoundaryProps,
): ErrorBoundaryProps["retry"] {
  useLayoutEffect(() => {
    boundariesFailing.add(retry);

    return () => {
      boundariesFailing.delete(retry);
    };
  }, [retry]);

  useEffect(() => {
    counts.boundaryShown(surface);
  }, [counts, surface, error]);

  return async () => {
    await retry();
    counts.boundaryRetried(surface, !boundariesFailing.has(retry));
  };
}
