import type { ReactNode } from "react";
import { MarkOrb } from "./mark-orb";
import { SiteFrame, SiteRule } from "./site-frame";

export function ThanksPage({
  bar,
  barCall,
  footer,
  title,
  actions,
  steps,
  links,
}: {
  bar: ReactNode;
  barCall?: ReactNode;
  footer: ReactNode;
  title: ReactNode;
  actions: ReactNode;
  steps: ReactNode;
  links: ReactNode;
}): React.JSX.Element {
  return (
    <SiteFrame bar={bar} barCall={barCall} footer={footer}>
      <main className="ui-landing-close ui-landing-thanks">
        <div>
          <h1 className="ui-landing-title">{title}</h1>
          <div className="ui-landing-actions">{actions}</div>
          <div className="ui-landing-thanks-steps">{steps}</div>
          <SiteRule />
          <div className="ui-landing-thanks-links">{links}</div>
        </div>
        <div className="ui-landing-close-art ui-landing-thanks-art">
          <MarkOrb />
        </div>
      </main>
      <SiteRule />
    </SiteFrame>
  );
}
