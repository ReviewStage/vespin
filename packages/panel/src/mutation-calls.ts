import {
  type DefaultError,
  MutationObserver,
  type UseMutationOptions,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";

interface MutationCalls<TData, TVariables> {
  readonly mutate: (variables: TVariables) => void;
  readonly mutateAsync: (variables: TVariables) => Promise<TData>;
}

const IGNORE = (): void => undefined;

export function useMutationCalls<
  TData = unknown,
  TError = DefaultError,
  TVariables = void,
  TContext = unknown,
>(
  options: UseMutationOptions<TData, TError, TVariables, TContext>,
): MutationCalls<TData, TVariables> {
  const client = useQueryClient();
  const [observer] = useState(() => new MutationObserver(client, options));
  useEffect(() => {
    observer.setOptions(options);
  }, [observer, options]);
  useEffect(() => observer.subscribe(IGNORE), [observer]);

  const [calls] = useState<MutationCalls<TData, TVariables>>(() => ({
    mutate: (variables) => {
      observer.mutate(variables).catch(IGNORE);
    },
    mutateAsync: (variables) => observer.mutate(variables),
  }));

  return calls;
}
