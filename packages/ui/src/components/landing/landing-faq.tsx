import { type ReactNode, useId } from "react";
import { FoldChevronDownIcon } from "../../icons/lucide-glyphs.js";
import { SiteRule } from "./site-frame.js";

export type LandingFaqItem = {
  readonly id: string;
  readonly question: string;
  readonly answer: ReactNode;
};

export function LandingFaq({
  title,
  lead,
  items,
}: {
  title: ReactNode;
  lead?: ReactNode;
  items: readonly LandingFaqItem[];
}): React.JSX.Element {
  const titleId = `${useId()}title`;

  return (
    <section className="ui-landing-faq" aria-labelledby={titleId}>
      <SiteRule />
      <div className="ui-landing-faq-body">
        <div className="ui-landing-faq-words">
          <h2 className="ui-landing-section-title" id={titleId}>
            {title}
          </h2>
          {lead === undefined ? null : <p className="ui-landing-lead">{lead}</p>}
        </div>
        <div className="ui-landing-faq-list">
          {items.map((item) => (
            <details key={item.id} className="ui-landing-faq-item">
              <summary className="ui-landing-faq-question">
                <h3 className="ui-landing-faq-name">{item.question}</h3>
                <span className="ui-landing-faq-turn" aria-hidden="true">
                  <FoldChevronDownIcon />
                </span>
              </summary>
              <div className="ui-landing-faq-answer">
                <span id={item.id} className="ui-landing-faq-anchor" />
                {item.answer}
              </div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
