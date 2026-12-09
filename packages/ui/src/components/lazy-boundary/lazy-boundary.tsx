import { Component, type ReactNode, Suspense } from "react";
import { ReloadState } from "../error-boundary/error-boundary.js";

export const LANDED_FAILURE = {
  HELD: "held",
  PASSED_UP: "passed-up",
} as const;

export type LandedFailure = (typeof LANDED_FAILURE)[keyof typeof LANDED_FAILURE];

interface Thrown {
  readonly cause: unknown;
  readonly landed?: boolean;
}

interface UnlandedBoundaryProps {
  readonly loaded: () => boolean;
  readonly reload: () => void;
  readonly landedFailure: LandedFailure;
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

  static getDerivedStateFromProps(
    props: UnlandedBoundaryProps,
    state: UnlandedBoundaryState,
  ): UnlandedBoundaryState | null {
    const { thrown } = state;

    if (thrown === undefined || thrown.landed !== undefined) return null;

    return { thrown: { cause: thrown.cause, landed: props.loaded() } };
  }

  retry = (): void => {
    if (this.state.thrown?.landed !== true) this.props.reload();
    this.setState({ thrown: undefined });
  };

  override render(): ReactNode {
    const { thrown } = this.state;

    if (thrown === undefined) return this.props.children;

    if (thrown.landed === true && this.props.landedFailure === LANDED_FAILURE.PASSED_UP)
      throw thrown.cause;

    return <ReloadState onReload={this.retry} />;
  }
}

export function LazyBoundary({
  fallback,
  loaded,
  reload = reloadDocument,
  landedFailure = LANDED_FAILURE.HELD,
  children,
}: {
  fallback: ReactNode;
  loaded: () => boolean;
  reload?: (() => void) | undefined;
  landedFailure?: LandedFailure | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Suspense fallback={fallback}>
      <UnlandedBoundary loaded={loaded} reload={reload} landedFailure={landedFailure}>
        {children}
      </UnlandedBoundary>
    </Suspense>
  );
}
