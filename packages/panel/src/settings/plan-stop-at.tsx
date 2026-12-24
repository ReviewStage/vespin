import { CREDENTIAL_WORDS } from "@repo/features/agent-credentials-model";
import { PLAN_STOP_AT, type SubscriptionKeySummary } from "@repo/features/provider-key-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import {
  DIALOG_TONE,
  Dialog,
  DialogActions,
  ErrorLine,
  NumberInput,
  SettingsRow,
  useConfirmDialog,
} from "@repo/ui";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { Struct } from "effect";
import { useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { ANSWER_ACCEPTED, useConfirmAct } from "../confirm-act.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { useFormDialog } from "../desktop/use-form-dialog.js";
import { failureShown } from "../failure-report.js";
import { useKeysWorkspace } from "./keys-workspace.js";
import { SwitchRow } from "./switch-row.js";

const WORDS = CREDENTIAL_WORDS;

const STOP_AT_REFUSED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: WORDS.STOP_AT_FAILED,
};

export interface StopAt {
  readonly shown: SubscriptionKeySummary;
  readonly entry: MenuAction;
  readonly dialog: React.JSX.Element;
}

export function useStopAt(plan: SubscriptionKeySummary): StopAt {
  const stopping = useMutation(actMutation(ACT_KIND.SUBSCRIPTION_STOP_AT));
  const workspaceId = useKeysWorkspace();
  const [capped, setCapped] = useState(false);
  const [percent, setPercent] = useState<number | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  const sent = stopping.isPending ? stopping.variables.stopAtPercent : undefined;
  const asked = capped ? (percent ?? undefined) : null;

  const shown: SubscriptionKeySummary =
    sent === undefined
      ? plan
      : sent === null
        ? Struct.omit(plan, ["stopAtPercent"])
        : { ...plan, stopAtPercent: sent };

  const confirmAct = useConfirmAct(stopping, {
    send: () =>
      asked === undefined
        ? Promise.resolve()
        : stopping.mutateAsync({ subscriptionId: plan.id, stopAtPercent: asked, workspaceId }),
    answered: (answer) => ("failure" in answer ? STOP_AT_REFUSED : ANSWER_ACCEPTED),
    failed: () => STOP_AT_REFUSED,
  });

  const confirm = useConfirmDialog(confirmAct, (refused) =>
    failureShown({
      surface: FAILURE_SURFACE.ACT,
      act: ACT_KIND.SUBSCRIPTION_STOP_AT,
      cause: stopping.error ?? stopping.data ?? refused,
    }),
  );

  const form = useFormDialog(confirm, asked !== undefined);

  const changed = (next: () => void) => {
    next();

    if (confirm.rejection !== undefined) confirm.ask();
  };

  const entry = {
    label: WORDS.USAGE_CAP,
    disabled: stopping.isPending,
    onSelect: () => {
      setCapped(shown.stopAtPercent !== undefined);
      setPercent(shown.stopAtPercent ?? PLAN_STOP_AT.SUGGESTED_PERCENT);
      confirm.ask();
    },
  };

  const dialog = (
    <Dialog
      open={form.open}
      title={WORDS.USAGE_CAP_TITLE}
      busy={form.settling}
      refused={form.refusal !== undefined}
      initialFocus={capped ? field : undefined}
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
      <SwitchRow
        label={WORDS.CAP_THIS_PLAN}
        detail={capped ? WORDS.CAPPED_WORDS : WORDS.NO_CAP_WORDS}
        checked={capped}
        disabled={form.settling}
        onChange={(on) => changed(() => setCapped(on))}
      />
      {capped ? (
        <SettingsRow label={WORDS.STOP_AT} labelsControl error={form.refusal}>
          {(control) => (
            <form
              className="w-chip-field max-w-full"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                form.submit();
              }}
            >
              <NumberInput
                ref={field}
                id={control.controlId}
                aria-labelledby={control.labelId}
                aria-describedby={control["aria-describedby"]}
                aria-invalid={control["aria-invalid"]}
                min={PLAN_STOP_AT.MIN_PERCENT}
                max={PLAN_STOP_AT.MAX_PERCENT}
                unit="%"
                value={percent}
                disabled={form.settling}
                onFocus={(event) => event.currentTarget.select()}
                onValueChange={(next) => changed(() => setPercent(next))}
              />
            </form>
          )}
        </SettingsRow>
      ) : null}
      {capped ? null : <ErrorLine error={form.refusal} />}
    </Dialog>
  );

  return { shown, entry, dialog };
}
