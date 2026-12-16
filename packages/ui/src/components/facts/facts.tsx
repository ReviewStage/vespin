import type { ReactNode } from "react";

export function Facts({
  ruled = false,
  columns = false,
  children,
}: {
  ruled?: boolean | undefined;
  columns?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <dl
      className="ui-facts"
      data-ruled={ruled ? "true" : undefined}
      data-columns={columns ? "true" : undefined}
    >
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
