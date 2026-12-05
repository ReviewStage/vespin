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

export function PermissionCoachLayer({
  dim,
  spotlight,
}: {
  dim: boolean;
  spotlight?: CoachRect | undefined;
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
    </div>
  );
}
