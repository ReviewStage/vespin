import {
  Children,
  type ComponentPropsWithRef,
  type ElementType,
  isValidElement,
  type ReactNode,
} from "react";

type TrayCardElement = "div" | "section" | "article" | "li";

export type TrayCardProps = ComponentPropsWithRef<"div"> & {
  as?: TrayCardElement | undefined;
  interactive?: boolean | undefined;
  selected?: boolean | undefined;
};

export function TrayCard({
  as = "div",
  interactive,
  selected,
  className,
  children,
  ...rest
}: TrayCardProps) {
  // SAFETY: `as` is one of four intrinsic elements, and each takes a div's attributes.
  const Tag = as as ElementType;
  const items = Children.toArray(children);
  const isFoot = (c: ReactNode) => isValidElement(c) && c.type === TrayCardFooter;
  const main = items.filter((c) => !isFoot(c));
  const foot = items.filter(isFoot);

  return (
    <Tag
      className={["ui-crd", className].filter(Boolean).join(" ")}
      data-interactive={interactive ? "" : undefined}
      data-selected={selected ? "" : undefined}
      {...rest}
    >
      {main.length > 0 && <div className="ui-crd__card">{main}</div>}
      {foot}
    </Tag>
  );
}

export type TrayCardHeaderProps = Omit<ComponentPropsWithRef<"div">, "title"> & {
  title?: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  titleAs?: "h2" | "h3" | "h4" | "p" | undefined;
};

export function TrayCardHeader({
  title,
  description,
  icon,
  action,
  titleAs = "h3",
  className,
  children,
  ...rest
}: TrayCardHeaderProps) {
  const Title: ElementType = titleAs;
  const has = (n: ReactNode) => n != null && n !== false && n !== "";

  return (
    <div className={["ui-crd__head", className].filter(Boolean).join(" ")} {...rest}>
      {has(icon) && <span className="ui-crd__icon">{icon}</span>}
      <div className="ui-crd__titles">
        {has(title) && <Title className="ui-crd__title">{title}</Title>}
        {has(description) && <p className="ui-crd__desc">{description}</p>}
        {children}
      </div>
      {has(action) && <div className="ui-crd__action">{action}</div>}
    </div>
  );
}

export type TrayCardContentProps = ComponentPropsWithRef<"div">;

export function TrayCardContent({ className, ...rest }: TrayCardContentProps) {
  return <div className={["ui-crd__body", className].filter(Boolean).join(" ")} {...rest} />;
}

export type TrayCardFooterProps = ComponentPropsWithRef<"div">;

export function TrayCardFooter({ className, ...rest }: TrayCardFooterProps) {
  return <div className={["ui-crd__foot", className].filter(Boolean).join(" ")} {...rest} />;
}
