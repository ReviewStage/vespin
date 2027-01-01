import { Component, type ReactNode } from "react";
import { ProductMark } from "../../marks/product-mark.js";
import { EMPTY_STATE_ACTION_LOOK, EmptyState } from "../empty-state/empty-state.js";
import { TEXT_ELEMENT, type TextElement } from "../text/text.js";

const SHOWN_FAILED = "This page could not be shown.";

const WORDS = {
  HEADING: "Something went wrong",
  RELOAD: "Reload",
} as const;

export const RELOAD_ROOM = {
  WINDOW: "window",
  REGION: "region",
} as const;

export type ReloadRoom = (typeof RELOAD_ROOM)[keyof typeof RELOAD_ROOM];

const HEADING_ELEMENT = {
  [RELOAD_ROOM.WINDOW]: TEXT_ELEMENT.H1,
  [RELOAD_ROOM.REGION]: TEXT_ELEMENT.H2,
} as const satisfies Record<ReloadRoom, TextElement>;

const WINDOW =
  "ui-reload-state fixed inset-0 flex flex-col overflow-x-hidden overflow-y-auto bg-ground in-data-[ui-profile=desktop]:[&_.ui-button]:[-webkit-app-region:no-drag]";

export function ReloadState({
  failure = SHOWN_FAILED,
  room = RELOAD_ROOM.REGION,
  onReload,
}: {
  failure?: string | undefined;
  room?: ReloadRoom | undefined;
  onReload: () => void;
}): React.JSX.Element {
  const state = (
    <EmptyState
      icon={<ProductMark inherit />}
      title={WORDS.HEADING}
      titleAs={HEADING_ELEMENT[room]}
      alert
      action={{ label: WORDS.RELOAD, look: EMPTY_STATE_ACTION_LOOK.PRIMARY, onClick: onReload }}
    >
      {failure}
    </EmptyState>
  );

  if (room === RELOAD_ROOM.REGION) return state;

  return (
    <div className={WINDOW}>
      <div
        className="ui-reload-state-drag absolute inset-x-0 top-0 h-ui-40 in-data-[ui-profile=desktop]:[-webkit-app-region:drag]"
        aria-hidden="true"
      />
      {state}
    </div>
  );
}

interface ErrorBoundaryProps {
  readonly failure?: string | undefined;
  readonly room?: ReloadRoom | undefined;
  readonly onReload?: (() => void) | undefined;
  readonly onFailedChanged?: ((failed: boolean) => void) | undefined;
  readonly children?: ReactNode;
}

interface ErrorBoundaryState {
  readonly failed: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { failed: true };
  }

  override componentDidCatch(): void {
    this.props.onFailedChanged?.(true);
  }

  override componentDidUpdate(_: ErrorBoundaryProps, before: ErrorBoundaryState): void {
    if (before.failed && !this.state.failed) this.props.onFailedChanged?.(false);
  }

  reload = (): void => {
    this.props.onReload?.();
    this.setState({ failed: false });
  };

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;

    return (
      <ReloadState failure={this.props.failure} room={this.props.room} onReload={this.reload} />
    );
  }
}
