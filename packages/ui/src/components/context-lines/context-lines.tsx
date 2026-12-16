import type { ReactNode } from "react";
import { OneLine } from "../one-line/one-line.js";

function ContextLine({ words }: { words: string }): React.JSX.Element {
  return (
    <OneLine className="ui-context-line" words={words}>
      {words}
    </OneLine>
  );
}

export function ContextLines({
  before,
  after,
  children,
}: {
  before?: string | null | undefined;
  after?: string | null | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span className="ui-context-lines">
      {before === undefined || before === null ? null : <ContextLine words={before} />}
      <span className="ui-context-lines-match">{children}</span>
      {after === undefined || after === null ? null : <ContextLine words={after} />}
    </span>
  );
}
