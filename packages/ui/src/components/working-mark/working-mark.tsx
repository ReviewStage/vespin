const WORKING_DOTS = [
  { dot: "lead", restsOn: 1, tail: false },
  { dot: "lead-tail", restsOn: 0, tail: true },
  { dot: "trail", restsOn: 5, tail: false },
  { dot: "trail-tail", restsOn: 4, tail: true },
] as const;

const CELL = 3;

const PITCH = 5;

const SIDE = 16;

const INSET = (SIDE - (2 * PITCH + CELL)) / 2;

const TRACK = [
  [0, 0],
  [1, 0],
  [2, 0],
  [2, 1],
  [2, 2],
  [1, 2],
  [0, 2],
  [0, 1],
] as const;

function cellStyle(column: number, row: number): React.CSSProperties {
  const percent = (pixels: number) => `${(pixels / SIDE) * 100}%`;

  return {
    left: percent(INSET + column * PITCH),
    top: percent(INSET + row * PITCH),
    width: percent(CELL),
    height: percent(CELL),
  };
}

function cellTransform(index: number): string {
  const [column, row] = TRACK[index % TRACK.length] ?? TRACK[0];
  const step = (cells: number) => `${Number(((cells * PITCH * 100) / CELL).toFixed(3))}%`;

  return `translate(${step(column)}, ${step(row)})`;
}

function WorkingDots(): React.JSX.Element {
  return (
    <>
      {WORKING_DOTS.map(({ dot, restsOn, tail }) => (
        <span
          key={dot}
          className={`ui-working-mark-dot absolute rounded-avatar-tile bg-current${tail ? " opacity-60" : ""}`}
          data-dot={dot}
          style={{ ...cellStyle(0, 0), transform: cellTransform(restsOn) }}
        />
      ))}
    </>
  );
}

export function WorkingMark(): React.JSX.Element {
  return (
    <span
      className="ui-working-mark relative inline-block size-working-mark flex-none align-middle"
      aria-hidden="true"
    >
      {TRACK.map(([column, row], index) => (
        <span
          key={index}
          className="ui-working-mark-track absolute rounded-avatar-tile bg-current opacity-30"
          style={cellStyle(column, row)}
        />
      ))}
      <WorkingDots />
    </span>
  );
}
