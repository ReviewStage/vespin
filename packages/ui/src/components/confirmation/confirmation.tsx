import type { ComponentProps, ReactNode } from "react";
import { said } from "../../said.js";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "../../shadcn/item.js";

export function Confirmation({
  label,
  icon,
  title,
  description,
  actions,
  children,
  ...props
}: Omit<ComponentProps<typeof Item>, "title" | "size" | "variant" | "aria-label" | "role"> & {
  label: string;
  icon: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions: ReactNode;
}): React.JSX.Element {
  return (
    <Item {...props} variant="outline" size="sm" role="group" aria-label={label}>
      <div className="flex min-w-0 items-start gap-ui-8">
        <ItemMedia className="h-lh text-label">{icon}</ItemMedia>
        <ItemContent>
          <ItemTitle className="text-label font-label text-foreground">{title}</ItemTitle>
          {said(description) ? <ItemDescription>{description}</ItemDescription> : null}
        </ItemContent>
      </div>
      {children}
      {actions}
    </Item>
  );
}

export function ConfirmationActions({ children }: { children: ReactNode }): React.JSX.Element {
  return <ItemActions className="justify-end">{children}</ItemActions>;
}
