import type { ReactNode } from "react";
import {
  SELECTED_FILL_CLASS,
  SelectedFillEdges,
  useSelectedFill,
} from "../selected-fill/selected-fill.js";

export interface InlineCodeProps {
  children?: ReactNode;
}

function ownNothing(): undefined {
  return undefined;
}

export function InlineCode({ children }: InlineCodeProps): ReactNode {
  const ref = useSelectedFill(true, ownNothing);

  return (
    <code ref={ref} className={`ui-inline-code ${SELECTED_FILL_CLASS}`}>
      {children}
      <SelectedFillEdges />
    </code>
  );
}
