import type { ReactNode } from "react";

export const FACTS_LOOK = {
  SPREAD: "spread",
  LEADING: "leading",
} as const;

export type FactsLook = (typeof FACTS_LOOK)[keyof typeof FACTS_LOOK];

export function Facts({
  ruled = false,
  look = FACTS_LOOK.SPREAD,
  children,
}: {
  ruled?: boolean | undefined;
  look?: FactsLook | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <dl className="ui-facts" data-ruled={ruled ? "true" : undefined} data-look={look}>
      {children}
    </dl>
  );
}

export function Fact({
  icon,
  label,
  children,
}: {
  icon?: ReactNode;
  label: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="ui-fact">
      <dt className="ui-fact-label">
        {icon === undefined ? null : (
          <span className="ui-fact-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        {label}
      </dt>
      <dd className="ui-fact-value">{children}</dd>
    </div>
  );
}
