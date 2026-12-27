import { CREDENTIAL_WORDS } from "@repo/features/agent-credentials-model";
import { percentWords } from "@repo/features/plan-usage-model";
import { PLAN_STOP_AT, type SubscriptionKeySummary } from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  footerToneOf,
  ListSection,
  Screen,
  SettingsForm,
  StepperRow,
  ToggleRow,
  useAsyncAction,
} from "@repo/ui-native";
import { useState } from "react";
import { useCloseSheet } from "../close-sheet.js";
import { useHostActs } from "../host/host-provider.js";
import { SheetBar } from "../sheet-bar.js";
import { useTasksWorkspace } from "../tasks/tasks-workspace.js";
import { refusalOf, useWrite } from "../use-write.js";

const STEP_PERCENT = 5;

export function UsageCap({ plan }: { readonly plan: SubscriptionKeySummary }) {
  const acts = useHostActs();
  const write = useWrite();
  const close = useCloseSheet();
  const workspaceId = useTasksWorkspace()?.id;
  const [capped, setCapped] = useState(plan.stopAtPercent !== undefined);
  const [percent, setPercent] = useState(plan.stopAtPercent ?? PLAN_STOP_AT.SUGGESTED_PERCENT);
  const save = useAsyncAction<string>(() => CREDENTIAL_WORDS.STOP_AT_FAILED);

  const send = () => {
    if (workspaceId === undefined) return;

    void save
      .run(() =>
        refusalOf(
          write,
          () =>
            acts[ACT_KIND.SUBSCRIPTION_STOP_AT]({
              subscriptionId: plan.id,
              stopAtPercent: capped ? percent : null,
              workspaceId,
            }),
          (answer) => ("failure" in answer ? CREDENTIAL_WORDS.STOP_AT_FAILED : undefined),
        ),
      )
      .then((saved) => {
        if (saved) close();
      });
  };

  return (
    <>
      <SheetBar
        title={CREDENTIAL_WORDS.USAGE_CAP_TITLE}
        act={{ words: CREDENTIAL_WORDS.SAVE, disabled: save.running, onPress: send }}
        onCancel={close}
      />
      <Screen>
        <SettingsForm>
          <ListSection
            footer={
              save.refusal ??
              (capped ? CREDENTIAL_WORDS.CAPPED_WORDS : CREDENTIAL_WORDS.NO_CAP_WORDS)
            }
            footerTone={footerToneOf(save.refusal)}
          >
            <ToggleRow
              label={CREDENTIAL_WORDS.CAP_THIS_PLAN}
              on={capped}
              disabled={save.running}
              onChange={(on) => {
                setCapped(on);
                save.clear();
              }}
              testId="usage-cap-toggle"
            />
            {capped ? (
              <StepperRow
                label={`${CREDENTIAL_WORDS.STOP_AT} ${percentWords(percent)}`}
                value={percent}
                disabled={save.running}
                step={STEP_PERCENT}
                min={PLAN_STOP_AT.MIN_PERCENT}
                max={PLAN_STOP_AT.MAX_PERCENT}
                onChange={(next) => {
                  setPercent(next);
                  save.clear();
                }}
              />
            ) : null}
          </ListSection>
        </SettingsForm>
      </Screen>
    </>
  );
}
