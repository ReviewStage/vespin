import type { SentrySendSpan } from "@repo/features/sentry-tracing";
import { FAILURE_SURFACE, failureAboutOf } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import type { PortActKind, SettingUpdatePayload } from "@repo/host/contract";
import type { AppSettingField, AppSettingValue } from "@repo/settings";
import { mutationOptions } from "@tanstack/react-query";
import { type ActResult, type ActVariables, sendAct, toastActFailure } from "./act.js";
import { tracedSend } from "./send-traces.js";

export function actMutation<Kind extends PortActKind>(kind: Kind) {
  return mutationOptions<ActResult<Kind>, Error, ActVariables<Kind>>({
    mutationKey: [kind],
    mutationFn: (variables) => sendAct(kind, variables),
  });
}

export function sendMutation<Kind extends PortActKind>(
  kind: Kind,
  spanOf: (variables: ActVariables<Kind>) => SentrySendSpan | undefined,
) {
  return mutationOptions<ActResult<Kind>, Error, ActVariables<Kind>>({
    mutationKey: [kind],
    mutationFn: (variables) =>
      tracedSend(spanOf(variables), (trace) => sendAct(kind, variables, trace)),
  });
}

export function pressMutation<Kind extends PortActKind>(kind: Kind) {
  return mutationOptions<ActResult<Kind>, Error, ActVariables<Kind>>({
    ...actMutation(kind),
    onError: (cause, variables) =>
      toastActFailure({
        surface: FAILURE_SURFACE.ACT,
        act: kind,
        cause,
        about: failureAboutOf(variables),
      }),
  });
}

export interface SettingWrite<Field extends AppSettingField = AppSettingField> {
  readonly field: Field;
  readonly value: AppSettingValue<Field>;
}

export function settingMutation() {
  return mutationOptions({
    mutationKey: [ACT_KIND.SETTING_UPDATE],
    mutationFn: ({ field, value }: SettingWrite) =>
      // SAFETY: a value is read as its own field's, which a writer generic in the field cannot show the compiler.
      sendAct(ACT_KIND.SETTING_UPDATE, { field, value } as SettingUpdatePayload),
  });
}
