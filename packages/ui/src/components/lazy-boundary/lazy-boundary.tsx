import { Component, type ReactNode, Suspense } from "react";
import { ReloadState } from "../error-boundary/error-boundary.js";

interface Thrown {
  readonly cause: unknown;
}

interface UnlandedBoundaryProps {
  readonly loaded: () => boolean;
  readonly reload: () => void;
  readonly children: ReactNode;
}

interface UnlandedBoundaryState {
  readonly thrown: Thrown | undefined;
}

function reloadDocument(): void {
  location.reload();
}

class UnlandedBoundary extends Component<UnlandedBoundaryProps, UnlandedBoundaryState> {
  override state: UnlandedBoundaryState = { thrown: undefined };

  static getDerivedStateFromError(cause: unknown): UnlandedBoundaryState {
    return { thrown: { cause } };
  }

  override render(): ReactNode {
    const { thrown } = this.state;

    if (thrown === undefined) return this.props.children;

    if (this.props.loaded()) throw thrown.cause;

    return <ReloadState onReload={this.props.reload} />;
  }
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
  return (
    <Suspense fallback={fallback}>
      <UnlandedBoundary loaded={loaded} reload={reload}>
        {children}
      </UnlandedBoundary>
    </Suspense>
  );
}
