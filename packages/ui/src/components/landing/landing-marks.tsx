import { type ReactNode, useId } from "react";

export type LandingMark = {
  readonly id: string;
  readonly mark: ReactNode;
  readonly name: string;
};

function MarkRun({
  marks,
  labelledBy,
}: {
  marks: readonly LandingMark[];
  labelledBy?: string;
}): React.JSX.Element {
  return (
    <ul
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

  return (
    <div className="ui-landing-marks">
      <p className="ui-landing-marks-label" id={labelId}>
        {label}
      </p>
      <div className="ui-landing-marks-window">
        <div className="ui-landing-marks-track">
          <MarkRun marks={marks} labelledBy={labelId} />
          <MarkRun marks={marks} />
        </div>
      </div>
    </div>
  );
}
