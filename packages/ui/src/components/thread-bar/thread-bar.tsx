import { Button as ButtonPrimitive } from "@base-ui/react/button";
import type { ReactNode } from "react";

export function ThreadBar({
  open,
  onOpen,
  children,
}: {
  open: boolean;
  onOpen: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <ButtonPrimitive
      type="button"
      className="ui-thread-replies group/thread-bar -ms-ui-8 flex min-w-0 max-w-thread-replies items-center gap-ui-8 self-stretch rounded-ui-8 border-0 bg-transparent px-ui-8 py-ui-6 text-start font-ui text-caption text-muted-foreground inset-ring inset-ring-transparent cursor-press hover:bg-ground hover:inset-ring-border focus-visible:bg-ground focus-visible:inset-ring-border"
      aria-expanded={open}
      onClick={onOpen}
    >
      {children}
    </ButtonPrimitive>
  );
}
