import { CREDENTIAL_WORDS, stopAtLabel, stopAtTyped } from "@repo/features/agent-credentials-model";
import { PLAN_STOP_AT, type SubscriptionKeySummary } from "@repo/features/provider-key-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  DIALOG_TONE,
  Dialog,
  DialogActions,
  ErrorLine,
  STATUS_TONE,
  TEXT_FIELD_AUTO_COMPLETE,
  TEXT_FIELD_INPUT_MODE,
  TextField,
  useConfirmDialog,
} from "@repo/ui";
import { inputProblem } from "@repo/ui/reported-failure";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { Struct } from "effect";
import { useId, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED, useConfirmAct } from "../confirm-act.js";
import type { MenuEntry } from "../desktop/action-menu.js";
import { useFormDialog } from "../desktop/use-form-dialog.js";
import { failureShown } from "../failure-report.js";
import { type ToastNotice, useToast } from "../toast.js";

const WORDS = CREDENTIAL_WORDS;

const STOP_AT_REFUSED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: WORDS.STOP_AT_FAILED,
};

function stopAtFailed(cause: unknown): ToastNotice {
  return {
    words: WORDS.STOP_AT_FAILED,
    replayUnmasked: true,
    tone: STATUS_TONE.DANGER,
    failure: { surface: FAILURE_SURFACE.ACT, act: ACT_KIND.SUBSCRIPTION_STOP_AT, cause },
  };
}

export interface StopAt {
  readonly shown: SubscriptionKeySummary;
  readonly entry: MenuEntry;
  readonly dialog: React.JSX.Element;
}

export function useStopAt(plan: SubscriptionKeySummary): StopAt {
  const stopping = useMutation(actMutation(ACT_KIND.SUBSCRIPTION_STOP_AT));
  const toast = useToast();
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLInputElement | null>(null);
  const problemId = useId();
  const sent = stopping.isPending ? stopping.variables.stopAtPercent : undefined;
  const percent = stopAtTyped(typed);

  const shown: SubscriptionKeySummary =
    sent === undefined
      ? plan
      : sent === null
        ? Struct.omit(plan, ["stopAtPercent"])
        : { ...plan, stopAtPercent: sent };

  const stopAt = (stopAtPercent: number | null) => {
    void stopping.mutateAsync({ subscriptionId: plan.id, stopAtPercent }).then(
      (answer) => {
        if ("failure" in answer) toast(stopAtFailed(answer));
      },
      (cause: unknown) => toast(stopAtFailed(cause)),
    );
  };

  const confirmAct = useConfirmAct(stopping, {
    send: () =>
      percent === undefined
        ? Promise.resolve()
        : stopping.mutateAsync({ subscriptionId: plan.id, stopAtPercent: percent }),
    answered: (answer) => ("failure" in answer ? STOP_AT_REFUSED : ANSWER_ACCEPTED),
    failed: () => STOP_AT_REFUSED,
  });

  const confirm = useConfirmDialog({ subject: true, surfaceOpen: true }, confirmAct, (refused) =>
    failureShown({
      surface: FAILURE_SURFACE.ACT,
      act: ACT_KIND.SUBSCRIPTION_STOP_AT,
      cause: stopping.error ?? stopping.data ?? refused,
    }),
  );

  const form = useFormDialog(confirm, percent !== undefined);

  const change = (next: string) => {
    setTyped(next);

    if (confirm.rejection !== undefined) confirm.ask();
  };

  const problem =
    form.refusal ??
    (typed.trim() === "" || percent !== undefined
      ? undefined
      : inputProblem(WORDS.STOP_AT_INVALID));

  const percents = [...new Set([...PLAN_STOP_AT.CHOICES, shown.stopAtPercent ?? []].flat())];

  const entry = {
    label: WORDS.STOP_AT,
    items: [
      ...percents
        .toSorted((a, b) => b - a)
        .map((choice) => ({
          label: stopAtLabel(choice),
          checked: shown.stopAtPercent === choice,
          disabled: stopping.isPending,
          onSelect: () => stopAt(choice),
        })),
      {
        label: WORDS.STOP_AT_CUSTOM,
        disabled: stopping.isPending,
        onSelect: () => {
          setTyped(shown.stopAtPercent === undefined ? "" : String(shown.stopAtPercent));
          confirm.ask();
        },
      },
      ...(shown.stopAtPercent === undefined
        ? []
        : [
            {
              label: WORDS.STOP_AT_REMOVE,
              disabled: stopping.isPending,
              onSelect: () => stopAt(null),
            },
          ]),
    ],
  };

  const dialog = (
    <Dialog
      open={form.open}
      title={WORDS.STOP_AT_TITLE}
      subtitle={WORDS.STOP_AT_SUBTITLE}
      replayUnmasked
      busy={form.settling}
      refused={form.refusal !== undefined}
      initialFocus={field}
      onDismiss={form.dismiss}
      actions={
        <DialogActions
          onCancel={form.dismiss}
          act={{
            verb: WORDS.SAVE,
            tone: DIALOG_TONE.PRIMARY,
            running: WORDS.SAVING,
            ...form.act,
          }}
        />
      }
    >
      <TextField
        ref={field}
        label={WORDS.STOP_AT_FIELD}
        describedBy={problem === undefined ? undefined : problemId}
        invalid={problem !== undefined}
        autoComplete={TEXT_FIELD_AUTO_COMPLETE.OFF}
        autoCorrect={false}
        spellCheck={false}
        inputMode={TEXT_FIELD_INPUT_MODE.NUMERIC}
        placeholder={stopAtLabel(PLAN_STOP_AT.CHOICES[3])}
        selectOnFocus
        value={typed}
        disabled={form.settling}
        onEnter={form.submit}
        onChange={change}
      />
      <ErrorLine id={problemId} error={problem} />
    </Dialog>
  );

  return { shown, entry, dialog };
}
