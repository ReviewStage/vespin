import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { ScreenFailure } from "@repo/ui-native";
import { type ErrorBoundaryProps, Stack } from "expo-router";
import { useEffect } from "react";
import { useScreenFailureReport } from "./crash-reports.js";
import { useCountedBoundary } from "./failure-counts.js";
import { failureCounts } from "./failure-reports.js";
import { releaseSplash } from "./splash.js";

export function ScreenBoundary(props: ErrorBoundaryProps) {
  const { error } = props;
  useScreenFailureReport(error);
  const retry = useCountedBoundary(failureCounts, PRODUCT_SURFACE.SCREEN, props);

  return (
    <>
      <Stack.Screen options={{ title: "" }} />
      <ScreenFailure error={error} retry={retry} />
    </>
  );
}

export function RootBoundary(props: ErrorBoundaryProps) {
  const { error } = props;
  useScreenFailureReport(error);
  const retry = useCountedBoundary(failureCounts, PRODUCT_SURFACE.APP, props);
  useEffect(releaseSplash, []);

  return <ScreenFailure error={error} retry={retry} />;
}
