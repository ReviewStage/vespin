import type { ReactNode } from "react";
import { FoldChevronDownIcon } from "../../icons/lucide-glyphs.js";

export function AnswerFold({
  anchor,
  question,
  children,
}: {
  anchor: string;
  question: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <details className="ui-answer-fold">
      <summary className="ui-answer-fold-question">
        <h3 className="ui-answer-fold-name">{question}</h3>
        <span className="ui-answer-fold-turn" aria-hidden="true">
          <FoldChevronDownIcon />
        </span>
      </summary>
      <div className="ui-answer-fold-answer">
        <span id={anchor} className="ui-answer-fold-anchor" />
        {children}
      </div>
    </details>
  );
}
