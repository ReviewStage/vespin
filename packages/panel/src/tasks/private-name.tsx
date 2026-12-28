import { managerLockWords } from "@repo/features/manager-members-view";
import { OneLine, PrivateMark } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { Predicate } from "effect";
import type { ReactNode } from "react";

export function PrivateLock({ words }: { words: string }): React.JSX.Element {
  return (
    <span className="flex-none">
      <ReplayPrivate>
        <PrivateMark label={words} />
      </ReplayPrivate>
    </span>
  );
}

export function lockOf(
  agent: Parameters<typeof managerLockWords>[0],
): React.JSX.Element | undefined {
  const words = managerLockWords(agent);

  return words === undefined ? undefined : <PrivateLock words={words} />;
}

export function PrivateName({
  lock,
  children,
}: {
  lock: string | undefined;
  children: ReactNode;
}): ReactNode {
  if (lock === undefined) return children;

  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-ui-4">
      {Predicate.isString(children) ? <OneLine>{children}</OneLine> : children}
      <PrivateLock words={lock} />
    </span>
  );
}
