import type { ReactNode } from "react";

export function LabeledRule({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="labeled-rule flex items-center gap-ui-8 text-caption font-caption text-muted-foreground">
      <span aria-hidden className="h-px flex-1 bg-border" />
      <span className="flex-none">{children}</span>
      <span aria-hidden className="h-px flex-1 bg-border" />
    </div>
  );
}
