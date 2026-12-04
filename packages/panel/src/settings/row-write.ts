import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { AppSettingField, AppSettingValue, SettingsUpdateResult } from "@repo/settings/wire";
import { STATUS_TONE } from "@repo/ui";
import { actionRefused } from "@repo/wire";
import { type UseMutationResult, useMutation } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { actFailureWords } from "../act.js";
import { type SettingWrite, settingMutation } from "../act-mutations.js";
import { showToast } from "../toast.js";

export interface SettingRefusal {
  readonly words: string;
  readonly cause: unknown;
}

export interface RowWrite<Value> {
  readonly run: (value: Value) => void;
  readonly ahead: { readonly value: Value } | undefined;
  readonly busy: boolean;
  readonly refusal: SettingRefusal | undefined;
  readonly savedAt: number;
  readonly settle: () => void;
}

interface RowWriteTerms<Value, Answer, Variables> {
  readonly ask: (value: Value) => Variables;
  readonly refused: (answer: Answer) => string | undefined;
  readonly drawn: (variables: Variables) => Value;
}

export type RowChange<Value> =
  | { readonly write: RowWrite<Value>; readonly onChange?: undefined }
  | { readonly onChange: (value: Value) => void; readonly write?: undefined };

function refusalOf<Answer>(
  answer: Answer | undefined,
  error: Error | null,
  refused: (answer: Answer) => string | undefined,
): SettingRefusal | undefined {
  if (error !== null) return { words: actFailureWords(error), cause: error };
  const words = answer === undefined ? undefined : refused(answer);

  return words === undefined ? undefined : { words, cause: answer };
}

export function rowWrite<Value, Answer, Variables>(
  mutation: UseMutationResult<Answer, Error, Variables>,
  terms: RowWriteTerms<Value, Answer, Variables>,
): RowWrite<Value> {
  const { mutate, reset, variables, data, error, isPending, isSuccess, submittedAt } = mutation;
  const refusal = isPending ? undefined : refusalOf(data, error, terms.refused);

  return {
    run: (value) => mutate(terms.ask(value)),
    ahead:
      variables !== undefined && refusal === undefined
        ? { value: terms.drawn(variables) }
        : undefined,
    busy: isPending,
    refusal,
    savedAt: isSuccess && refusal === undefined ? submittedAt : 0,
    settle: reset,
  };
}

function settingRowWrite<Field extends AppSettingField, Value>(
  mutation: UseMutationResult<SettingsUpdateResult, Error, SettingWrite>,
  field: Field,
  stored: (value: Value) => AppSettingValue<Field>,
  drawn: (value: AppSettingValue<Field>) => Value,
): RowWrite<Value> {
  return rowWrite(mutation, {
    ask: (value) => ({ field, value: stored(value) }),
    refused: actionRefused,
    // SAFETY: the row's mutation is its own and sends only `field`, so what it asked is that field's value.
    drawn: (variables) => drawn(variables.value as AppSettingValue<Field>),
  });
}

export function useSettingRowWrite<Field extends AppSettingField, Value>(
  field: Field,
  stored: (value: Value) => AppSettingValue<Field>,
  drawn: (value: AppSettingValue<Field>) => Value,
  toasts = false,
): RowWrite<Value> {
  const mutation = useMutation({
    ...settingMutation(),
    ...(toasts ? { onSettled: refusalToast(actionRefused) } : undefined),
  });

  return settingRowWrite(mutation, field, stored, drawn);
}

export function useSettledWrite<Value>(
  write: RowWrite<Value> | undefined,
  stored: Value | undefined,
): void {
  const seen = useRef(stored);
  const ahead = write?.ahead;
  const landed = write !== undefined && !write.busy && ahead !== undefined;
  const release = landed && (ahead.value === stored || seen.current !== stored);

  useEffect(() => {
    seen.current = stored;

    if (release) write.settle();
  }, [release, write, stored]);
}

export function refusalToast<Answer>(
  refused: (answer: Answer) => string | undefined,
): (answer: Answer | undefined, error: Error | null) => void {
  return (answer, error) => {
    const refusal = refusalOf(answer, error, refused);

    if (refusal === undefined) return;
    showToast({
      words: refusal.words,
      tone: STATUS_TONE.DANGER,
      failure: { surface: FAILURE_SURFACE.SETTING_WRITE, cause: refusal.cause },
    });
  };
}
