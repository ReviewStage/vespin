import { OneLine, PrivateMark } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { Predicate } from "effect";
import type { ReactNode } from "react";

export function PrivateLock(): React.JSX.Element {
  return (
    <span className="flex-none">
      <ReplayPrivate>
        <PrivateMark />
      </ReplayPrivate>
    </span>
  );
}

export function PrivateName({
  isPrivate,
  children,
}: {
  isPrivate: boolean | undefined;
  children: ReactNode;
}): ReactNode {
  if (isPrivate !== true) return children;

  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-ui-4">
      {Predicate.isString(children) ? <OneLine>{children}</OneLine> : children}
      <PrivateLock />
    </span>
  );
}
