import { selectAccountId } from "@repo/host/app-state-reads";

import { useCallback, useEffect, useState } from "react";
import { useAppState } from "./host/use-app-state.js";

interface Handed<Value> {
  readonly accountId: string;
  readonly value: Value;
}

export interface HandedValue<Value extends { readonly id: string }> {
  readonly useSignOut: (signedIn: boolean) => void;
  readonly useHand: () => (value: Value) => void;
  readonly useTake: (id: string | undefined) => Value | undefined;
}

export function handedValue<Value extends { readonly id: string }>(): HandedValue<Value> {
  let handed: Handed<Value> | undefined;

  function useSignOut(signedIn: boolean): void {
    useEffect(() => {
      if (!signedIn) handed = undefined;
    }, [signedIn]);
  }

  function useHand(): (value: Value) => void {
    const accountId = useAppState(selectAccountId);

    return useCallback(
      (value) => {
        handed = accountId === undefined ? undefined : { accountId, value };
      },
      [accountId],
    );
  }

  function useTake(id: string | undefined): Value | undefined {
    const accountId = useAppState(selectAccountId);

    const [taken] = useState(() =>
      id !== undefined &&
      handed !== undefined &&
      handed.accountId === accountId &&
      handed.value.id === id
        ? handed
        : undefined,
    );

    useEffect(() => {
      if (taken !== undefined && handed === taken) handed = undefined;
    }, [taken]);

    return taken?.value;
  }

  return { useSignOut, useHand, useTake };
}
