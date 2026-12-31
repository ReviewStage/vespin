import type { ReactNode } from "react";
import { cn } from "../../cn.js";
import { OneLine } from "../one-line/one-line.js";
import { usePhoneSettingsRows } from "../settings-row/settings-rows-look.js";

export function AccountWords({
  words,
  children,
}: {
  words?: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <OneLine
      className={cn(
        "ui-account-words min-w-0 flex-[1_1_0] font-text text-muted-foreground",
        usePhoneSettingsRows() && "text-label",
      )}
      words={words}
    >
      {children}
    </OneLine>
  );
}
