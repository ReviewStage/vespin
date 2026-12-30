import type { SentrySendSpan } from "@repo/features/sentry-tracing";
import { FAILURE_SURFACE, type FailureSurface, failureAboutOf } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import type { ActPortClient, PortActKind, SettingUpdatePayload } from "@repo/host/contract";
import { actMutation as hostActMutation } from "@repo/host/react";
import type { AppSettingField, AppSettingValue } from "@repo/settings";
import { mutationOptions } from "@tanstack/react-query";
import { Predicate } from "effect";
import {
  type ActResult,
  type ActVariables,
  actFailureWords,
  sendAct,
  toastActFailure,
  toastFailure,
} from "./act.js";
import { tracedSend } from "./send-traces.js";

// SAFETY: every property read is a kind of the port, sent by `sendAct` with that kind's own payload.
const SENT_ACTS: ActPortClient = new Proxy({} as ActPortClient, {
  get:
    <Kind extends PortActKind>(_none: ActPortClient, kind: Kind) =>
    (variables: ActVariables<Kind>) =>
      sendAct(kind, variables),
});

export function actMutation<Kind extends PortActKind>(kind: Kind) {
  return mutationOptions<ActResult<Kind>, Error, ActVariables<Kind>>(
    hostActMutation(SENT_ACTS, kind),
  );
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

type RefusedAnswer<Kind extends PortActKind> = Extract<
  ActResult<Kind>,
  { readonly failure: unknown }
>;

interface PressRefusal<Kind extends PortActKind> {
  readonly words?: (answer: RefusedAnswer<Kind>, variables: ActVariables<Kind>) => string;
  readonly surface?: FailureSurface;
}

function isRefusedAnswer<Kind extends PortActKind>(
  answer: ActResult<Kind>,
): answer is RefusedAnswer<Kind> {
  return Predicate.hasProperty(answer, "failure");
}

export function pressMutation<Kind extends PortActKind>(
  kind: Kind,
  { words = actFailureWords, surface = FAILURE_SURFACE.ACT }: PressRefusal<Kind> = {},
) {
  return mutationOptions<ActResult<Kind>, Error, ActVariables<Kind>>({
    ...actMutation(kind),
    onSuccess: (answer, variables) => {
      if (!isRefusedAnswer(answer)) return;

      toastFailure({
        words: words(answer, variables),
        surface,
        act: kind,
        cause: answer,
        about: failureAboutOf(variables),
      });
    },
    onError: (cause, variables) =>
      toastActFailure({ surface, act: kind, cause, about: failureAboutOf(variables) }),
  });
}

export interface SettingWrite<Field extends AppSettingField = AppSettingField> {
  readonly field: Field;
  readonly value: AppSettingValue<Field>;
}

export function settingMutation<Field extends AppSettingField = AppSettingField>() {
  return mutationOptions({
    mutationKey: [ACT_KIND.SETTING_UPDATE],
    mutationFn: ({ field, value }: SettingWrite<Field>) =>
      // SAFETY: a value is read as its own field's, which a writer generic in the field cannot show the compiler.
      sendAct(ACT_KIND.SETTING_UPDATE, { field, value } as SettingUpdatePayload),
  });
}
