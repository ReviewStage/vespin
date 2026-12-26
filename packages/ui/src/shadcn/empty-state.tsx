import type { ComponentPropsWithRef, ReactNode } from "react";
import type { TextElement } from "../components/text/text.js";

export type EmptyStateProps = Omit<ComponentPropsWithRef<"div">, "title"> & {
  title: ReactNode;
  titleAs?: TextElement | undefined;
  text?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  bare?: boolean | undefined;
  tall?: boolean | undefined;
};

export function EmptyState({
  title,
  titleAs: Title = "p",
  text,
  action,
  icon,
  bare,
  tall,
  className,
  ...rest
}: EmptyStateProps): React.JSX.Element {
  return (
    <div
      className={["ui-est", className].filter(Boolean).join(" ")}
      data-bare={bare || undefined}
      data-tall={tall || undefined}
      {...rest}
    >
      {icon != null && icon !== false && (
        <span className="ui-est__icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <Title className="ui-est__title">{title}</Title>
      {text != null && text !== false && <p className="ui-est__text">{text}</p>}
      {action != null && action !== false && <div className="ui-est__action">{action}</div>}
    </div>
  );
}
