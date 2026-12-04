import { cssCustomProperties } from "../../css.js";

interface CoachRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const COACH_SIDE = {
  TOP: "top",
  BOTTOM: "bottom",
  LEFT: "left",
  RIGHT: "right",
} as const;

const GHOST_HALF = 32;
const GHOST_LIFT = 72;

function px(value: number): string {
  return `${Math.round(value)}px`;
}

function spotlightProperties(spotlight: CoachRect | undefined) {
  const shown = spotlight ?? { x: 0, y: 0, width: 0, height: 0 };

  return cssCustomProperties({
    "--coach-pane-x": px(shown.x),
    "--coach-pane-y": px(shown.y),
    "--coach-pane-width": px(shown.width),
    "--coach-pane-height": px(shown.height),
  });
}

function ghostProperties(from: CoachRect, to: CoachRect) {
  const fromX = from.x + from.width / 2 - GHOST_HALF;
  const fromY = from.y + from.height / 2 - GHOST_HALF;
  const toX = to.x + to.width / 2 - GHOST_HALF;
  const toY = to.y + to.height / 4 - GHOST_HALF;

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
  dim,
  spotlight,
  hint,
  appIcon,
}: {
  dim: boolean;
  spotlight?: CoachRect | undefined;
  hint?: { readonly from: CoachRect; readonly to: CoachRect } | undefined;
  appIcon: string | undefined;
}): React.JSX.Element {
  return (
    <div className="ui-permission-coach" aria-hidden="true" style={spotlightProperties(spotlight)}>
      {dim ? (
        <>
          {Object.values(COACH_SIDE).map((side) => (
            <span key={side} className="ui-permission-coach-dim" data-side={side} />
          ))}
          {spotlight === undefined ? null : <span className="ui-permission-coach-ring" />}
        </>
      ) : null}
      {hint === undefined || appIcon === undefined ? null : (
        <img
          className="ui-permission-coach-ghost"
          src={appIcon}
          alt=""
          draggable={false}
          style={ghostProperties(hint.from, hint.to)}
        />
      )}
    </div>
  );
}
