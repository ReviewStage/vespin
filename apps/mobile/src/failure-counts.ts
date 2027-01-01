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

export interface FailureCounts {
  readonly boundaryShown: (surface: FailedSurface) => void;
  readonly boundaryRetried: (surface: FailedSurface, recovered: boolean) => void;
  readonly hostFailed: () => void;
  readonly hostRetried: () => void;
  readonly hostStood: () => void;
  readonly failureShown: (report: ShownFailureReport) => void;
}

export function failureCountsOver({ capture, context }: FailureCountSeams): FailureCounts {
  let hostRetrying = false;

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

  const hostRetryEnded = (recovered: boolean) => {
    if (!hostRetrying) return;
    hostRetrying = false;
    boundaryRetried(PRODUCT_SURFACE.HOST, recovered);
  };

  return {
    boundaryShown,
    boundaryRetried,
    hostFailed: () => {
      hostRetryEnded(false);
      boundaryShown(PRODUCT_SURFACE.HOST);
    },
    hostRetried: () => {
      hostRetrying = true;
    },
    hostStood: () => hostRetryEnded(true),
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
