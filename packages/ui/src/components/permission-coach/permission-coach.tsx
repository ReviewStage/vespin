import { cssCustomProperties } from "../../css.js";

interface CoachRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const GHOST_HALF = 32;
const GHOST_LIFT = 72;

function px(value: number): string {
  return `${Math.round(value)}px`;
}

function paneProperties(pane: CoachRect) {
  return cssCustomProperties({
    "--coach-pane-x": px(pane.x),
    "--coach-pane-y": px(pane.y),
    "--coach-pane-width": px(pane.width),
    "--coach-pane-height": px(pane.height),
  });
}

function ghostProperties(icon: CoachRect, pane: CoachRect) {
  const fromX = icon.x + icon.width / 2 - GHOST_HALF;
  const fromY = icon.y + icon.height / 2 - GHOST_HALF;
  const toX = pane.x + pane.width / 2 - GHOST_HALF;
  const toY = pane.y + pane.height / 4 - GHOST_HALF;

  return cssCustomProperties({
    "--coach-from-x": px(fromX),
    "--coach-from-y": px(fromY),
    "--coach-mid-x": px((fromX + toX) / 2),
    "--coach-mid-y": px(Math.min(fromY, toY) - GHOST_LIFT),
    "--coach-to-x": px(toX),
    "--coach-to-y": px(toY),
  });
}

export function PermissionCoachLayer({
  pane,
  icon,
  appIcon,
  dragging,
  hinting,
}: {
  pane: CoachRect;
  icon: CoachRect;
  appIcon: string | undefined;
  dragging: boolean;
  hinting: boolean;
}): React.JSX.Element {
  return (
    <div className="ui-permission-coach" aria-hidden="true" style={paneProperties(pane)}>
      {dragging ? (
        <>
          <span className="ui-permission-coach-dim" data-side="top" />
          <span className="ui-permission-coach-dim" data-side="bottom" />
          <span className="ui-permission-coach-dim" data-side="left" />
          <span className="ui-permission-coach-dim" data-side="right" />
          <span className="ui-permission-coach-ring" />
        </>
      ) : null}
      {hinting && !dragging && appIcon !== undefined ? (
        <img
          className="ui-permission-coach-ghost"
          src={appIcon}
          alt=""
          draggable={false}
          style={ghostProperties(icon, pane)}
        />
      ) : null}
    </div>
  );
}
