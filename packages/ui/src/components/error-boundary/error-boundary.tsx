import { Component, type ReactNode } from "react";
import { ProductMark } from "../../marks/product-mark.js";
import { ReplayWords } from "../../session-replay-marks.js";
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

/** The heading's level: the page's own in the whole window, a region's under the window's. */
const HEADING_ELEMENT = {
  [RELOAD_ROOM.WINDOW]: TEXT_ELEMENT.H1,
  [RELOAD_ROOM.REGION]: TEXT_ELEMENT.H2,
} as const satisfies Record<ReloadRoom, TextElement>;

/** The whole window's ground, with a strip along its top that drags the desktop's window, since a failed window has no title bar of its own; Reload is never dragged, so a short window whose words reach under the strip still takes its press. */
const WINDOW =
  "ui-reload-state fixed inset-0 flex flex-col overflow-x-hidden overflow-y-auto bg-ground in-data-[ui-profile=desktop]:[&_.ui-button]:[-webkit-app-region:no-drag]";

/** A place that failed to draw: the product's mark over the failure's words and Reload, as an empty state is drawn, over the window's ground where it stood in the whole window. */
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
      replayUnmasked
      alert
      action={{ label: WORDS.RELOAD, look: EMPTY_STATE_ACTION_LOOK.PRIMARY, onClick: onReload }}
    >
      <ReplayWords unmasked>{failure}</ReplayWords>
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
