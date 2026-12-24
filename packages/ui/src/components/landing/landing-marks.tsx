import { type ReactNode, type RefObject, useId } from "react";
import { useMarksTravel } from "./use-marks-travel.js";

export type LandingMark = {
  readonly id: string;
  readonly mark: ReactNode;
  readonly name: string;
};

function MarkRun({
  marks,
  labelledBy,
  measured,
}: {
  marks: readonly LandingMark[];
  labelledBy?: string;
  measured?: RefObject<HTMLUListElement | null>;
}): React.JSX.Element {
  return (
    <ul
      ref={measured}
      className="ui-landing-marks-run"
      aria-labelledby={labelledBy}
      aria-hidden={labelledBy === undefined}
    >
      {marks.map(({ id, mark, name }) => (
        <li key={id} className="ui-landing-mark">
          {mark}
          {name}
        </li>
      ))}
    </ul>
  );
}

export function LandingMarks({
  label,
  marks,
}: {
  label: string;
  marks: readonly LandingMark[];
}): React.JSX.Element {
  const labelId = `${useId()}label`;
  const { strip, track, run } = useMarksTravel();

  return (
    <div className="ui-landing-marks">
      <p className="ui-landing-marks-label" id={labelId}>
        {label}
      </p>
      <div className="ui-landing-marks-window" ref={strip}>
        <div className="ui-landing-marks-track" ref={track}>
          <MarkRun marks={marks} labelledBy={labelId} measured={run} />
          <MarkRun marks={marks} />
        </div>
      </div>
    </div>
  );
}
