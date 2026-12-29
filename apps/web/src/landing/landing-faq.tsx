import { AnswerFold } from "@repo/ui";
import { type ReactNode, useId } from "react";
import { SiteRule } from "./site-frame";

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
            <AnswerFold key={item.id} anchor={item.id} question={item.question}>
              {item.answer}
            </AnswerFold>
          ))}
        </div>
      </div>
    </section>
  );
}
