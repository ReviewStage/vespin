import type { ReactNode } from "react";

function RevealedRows({ rows }: { rows: ReactNode }): React.JSX.Element | null {
  if (rows === null || rows === undefined || rows === false) return null;

  return <div className="ui-reveal">{rows}</div>;
}

export function Reveal({
  shown,
  children,
}: {
  shown: boolean;
  children: ReactNode;
}): React.JSX.Element | null {
  return <RevealedRows rows={shown ? children : null} />;
}

export function RevealChoice<Value extends string>({
  value,
  children,
}: {
  value: Value;
  children: (value: Value) => ReactNode;
}): React.JSX.Element | null {
  return <RevealedRows key={value} rows={children(value)} />;
}
