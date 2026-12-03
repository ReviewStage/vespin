import { ScreenFailure } from "@repo/ui-native";
import { type ErrorBoundaryProps, Stack } from "expo-router";
import { useEffect } from "react";
import { useScreenFailureReport } from "./crash-reports.js";
import { releaseSplash } from "./splash.js";

export function ScreenBoundary({ error, retry }: ErrorBoundaryProps) {
  useScreenFailureReport(error);

  return (
    <>
      <Stack.Screen options={{ title: "" }} />
      <ScreenFailure error={error} retry={retry} />
    </>
  );
}

export function RootBoundary({ error, retry }: ErrorBoundaryProps) {
  useScreenFailureReport(error);
  useEffect(releaseSplash, []);

  return <ScreenFailure error={error} retry={retry} />;
}
