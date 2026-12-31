import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";

const WORDS = {
  SHOW_EVERYONE: "Show everyone",
  SHOW_ALL_MANAGERS: "Show all managers",
  SHOW_ALL_PROVIDERS: "Show all providers",
  RESET_FILTERS: "Reset filters",
} as const;

export interface UsageFilterNames {
  readonly memberName?: string | undefined;
  readonly managerName?: string | undefined;
  readonly providerName?: string | undefined;
}

function resetsOf({ memberName, managerName, providerName }: UsageFilterNames): readonly string[] {
  return [
    ...(memberName === undefined ? [] : [WORDS.SHOW_EVERYONE]),
    ...(managerName === undefined ? [] : [WORDS.SHOW_ALL_MANAGERS]),
    ...(providerName === undefined ? [] : [WORDS.SHOW_ALL_PROVIDERS]),
  ];
}

export function usageFiltered(names: UsageFilterNames): boolean {
  return resetsOf(names).length > 0;
}

export function resetFiltersLabel(names: UsageFilterNames): string {
  const [first = WORDS.RESET_FILTERS, ...rest] = resetsOf(names);

  return rest.length === 0 ? first : WORDS.RESET_FILTERS;
}

export function NoFilteredUsage({
  memberName,
  managerName,
  providerName,
}: UsageFilterNames): ReactNode {
  return (
    <>
      No {providerName === undefined ? null : `${providerName} `}usage
      {memberName === undefined ? null : (
        <>
          {" "}
          for <ReplayPrivate>{memberName}</ReplayPrivate>
        </>
      )}
      {managerName === undefined ? null : (
        <>
          {" "}
          under <ReplayPrivate>{managerName}</ReplayPrivate>
        </>
      )}{" "}
      in these days
    </>
  );
}
