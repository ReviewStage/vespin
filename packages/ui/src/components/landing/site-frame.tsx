import { type ReactNode, useEffect, useState } from "react";
import { LandingWordmark } from "./landing-wordmark.js";

const FLOAT = { AFTER: 24, BEFORE: 4 } as const;

function useFloating(): boolean {
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    const read = (): void =>
      setFloating((was) => (was ? window.scrollY > FLOAT.BEFORE : window.scrollY > FLOAT.AFTER));

    read();
    window.addEventListener("scroll", read, { passive: true });

    return () => window.removeEventListener("scroll", read);
  }, []);

  return floating;
}

export function SiteRule(): React.JSX.Element {
  return <div className="ui-landing-rule" aria-hidden="true" />;
}

export function SiteBarPages({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className="ui-landing-bar-pages">{children}</span>;
}

/** How the frame is dressed: the site's own ground, or the landing's warm paper. */
export const SITE_LOOK = {
  PLAIN: "plain",
  PAPER: "paper",
} as const;

export type SiteLook = (typeof SITE_LOOK)[keyof typeof SITE_LOOK];

export function SiteFrame({
  bar,
  barCall,
  footer,
  look = SITE_LOOK.PLAIN,
  children,
}: {
  bar?: ReactNode;
  barCall?: ReactNode;
  footer?: ReactNode;
  look?: SiteLook | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const floating = useFloating();

  return (
    <div className="ui-landing-page" data-look={look}>
      {bar === undefined || bar === null ? null : (
        <header className="ui-landing-bar" data-floating={floating}>
          <div className="ui-landing-bar-in">
            {bar}
            {barCall === undefined ? null : <span className="ui-landing-bar-call">{barCall}</span>}
          </div>
        </header>
      )}
      {children}
      {footer === undefined || footer === null ? null : (
        <footer className="ui-landing-foot">
          <div className="ui-landing-foot-links">{footer}</div>
          <div className="ui-landing-foot-art">
            <LandingWordmark />
          </div>
        </footer>
      )}
    </div>
  );
}
