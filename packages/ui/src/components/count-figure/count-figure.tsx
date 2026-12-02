const COUNT_CAP = 99;

export function cappedCount(value: number): string {
  return value > COUNT_CAP ? `${COUNT_CAP}+` : String(value);
}

export function CountFigure({ value }: { value: number }): React.JSX.Element {
  if (value <= COUNT_CAP) return <>{value}</>;

  return (
    <>
      <span aria-hidden="true">{cappedCount(value)}</span>
      <span className="ui-visually-hidden">{value}</span>
    </>
  );
}
