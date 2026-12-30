import { selectAccountId } from "@repo/host/app-state-reads";
import { Predicate } from "effect";
import { useLayoutEffect } from "react";
import { Settings } from "react-native";
import { useAppState } from "./host/use-app-state.js";

type AccountClear = (endedAccountId: string) => void;

const KEPT_FOR_KEY = "accountKeptFor";

const clears: AccountClear[] = [];

let standing: string | undefined;

let generation = 0;

export function onAccountEnd(clear: AccountClear): void {
  clears.push(clear);
}

export function accountGeneration(): number {
  return generation;
}

function endAccount(accountId: string): void {
  generation += 1;

  for (const clear of clears) {
    try {
      clear(accountId);
    } catch (cause: unknown) {
      console.error("Something the account left on the device was not cleared.", cause);
    }
  }
}

export function followAccount(accountId: string | undefined): void {
  if (accountId === standing) return;

  const keptFor: unknown = standing ?? Settings.get(KEPT_FOR_KEY);
  standing = accountId;

  if (Predicate.isString(keptFor) && keptFor !== accountId) endAccount(keptFor);
  Settings.set({ [KEPT_FOR_KEY]: accountId ?? null });
}

export function useAccountEnds(): void {
  const accountId = useAppState(selectAccountId);

  useLayoutEffect(() => followAccount(accountId), [accountId]);
}
