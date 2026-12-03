import { type ReactNode, Suspense } from "react";
import { ErrorBoundary } from "../error-boundary/error-boundary.js";

function reloadDocument(): void {
  location.reload();
}

export function LazyBoundary({
  fallback,
  loaded,
  reload = reloadDocument,
  children,
}: {
  fallback: ReactNode;
  loaded: () => boolean;
  reload?: (() => void) | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const reloadUnlanded = (): void => {
    if (!loaded()) reload();
  };

  return (
    <Suspense fallback={fallback}>
      <ErrorBoundary onReload={reloadUnlanded}>{children}</ErrorBoundary>
    </Suspense>
  );
}
