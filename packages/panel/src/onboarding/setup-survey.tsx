import { ACT_KIND } from "@repo/host/acts";
import {
  APP_SETTING_SCHEMA,
  type OnboardingSurvey,
  onboardingSurveyFrom,
  onboardingSurveyStored,
  SURVEY_OPTIONS,
  SURVEY_OTHER,
  SURVEY_OTHER_MAX_CHARS,
  SURVEY_QUESTION,
  type SurveyDraft,
  type SurveyOption,
  sameSurveyAnswers,
  surveyDraftAnswered,
  surveyInOfferedOrder,
  surveyKept,
} from "@repo/settings";
import { FormField, GAP, Stack, TextField, TOGGLE_GROUP_VARIANT, ToggleGroup } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { selectAppSettingsView, useAppStateSlice } from "../use-app-state.js";

export interface Survey {
  readonly answers: SurveyDraft;
  readonly answered: boolean;
  readonly answer: (change: SurveyDraft) => void;
  readonly keep: () => void;
}

function Question<Value extends string>({
  label,
  options,
  value,
  other,
  onPick,
  onOther,
}: {
  label: string;
  options: readonly SurveyOption<Value>[];
  value: readonly Value[];
  other: string | undefined;
  onPick: (picked: readonly Value[]) => void;
  onOther: (words: string) => void;
}): React.JSX.Element {
  return (
    <Stack gap={GAP.TIGHT}>
      <FormField label={label}>
        {(control) => (
          <ToggleGroup
            aria-labelledby={control.labelId}
            aria-describedby={control["aria-describedby"]}
            variant={TOGGLE_GROUP_VARIANT.BUTTONS}
            items={options}
            value={value}
            onChange={onPick}
          />
        )}
      </FormField>
      {value.some((picked) => picked === SURVEY_OTHER) ? (
        <ReplayPrivate>
          <TextField
            label={`${label} Other`}
            value={other ?? ""}
            placeholder="Tell us more"
            maxLength={SURVEY_OTHER_MAX_CHARS}
            autoFocus
            onChange={onOther}
          />
        </ReplayPrivate>
      ) : null}
    </Stack>
  );
}

export function useSurvey(): Survey {
  const { mutate: updateSetting } = useMutation(actMutation(ACT_KIND.SETTING_UPDATE));

  const stored = onboardingSurveyFrom(useAppStateSlice(selectAppSettingsView)?.onboardingSurvey);

  const [draft, setDraft] = useState<SurveyDraft>();
  const saving = useRef<OnboardingSurvey | undefined>(undefined);
  const answers = draft ?? stored ?? {};

  const answered = surveyDraftAnswered(answers);

  const keep = () => {
    if (!answered && (saving.current ?? stored) === undefined) return;
    const keeping = surveyKept(answers);

    if (sameSurveyAnswers(saving.current ?? stored, keeping)) return;
    saving.current = keeping;
    updateSetting(
      {
        field: APP_SETTING_SCHEMA.onboardingSurvey.field,
        value: onboardingSurveyStored(keeping),
      },
      {
        onError: () => {
          if (saving.current === keeping) saving.current = undefined;
        },
      },
    );
  };

  return {
    answers,
    answered,
    answer: (change) => setDraft({ ...answers, ...change }),
    keep,
  };
}

export function SurveyQuestions({ survey }: { survey: Survey }): React.JSX.Element {
  const { answers, answer } = survey;

  return (
    <Stack gap={GAP.FIELD}>
      <Question
        label={SURVEY_QUESTION.REFERRAL}
        options={SURVEY_OPTIONS.REFERRAL}
        value={answers.referral ?? []}
        other={answers.referralOther}
        onPick={(picked) =>
          answer({ referral: surveyInOfferedOrder(SURVEY_OPTIONS.REFERRAL, picked) })
        }
        onOther={(referralOther) => answer({ referralOther })}
      />
      <Question
        label={SURVEY_QUESTION.ROLE}
        options={SURVEY_OPTIONS.ROLE}
        value={answers.role ?? []}
        other={answers.roleOther}
        onPick={(picked) => answer({ role: surveyInOfferedOrder(SURVEY_OPTIONS.ROLE, picked) })}
        onOther={(roleOther) => answer({ roleOther })}
      />
      <Question
        label={SURVEY_QUESTION.INTENT}
        options={SURVEY_OPTIONS.INTENT}
        value={answers.intent ?? []}
        other={answers.intentOther}
        onPick={(picked) => answer({ intent: surveyInOfferedOrder(SURVEY_OPTIONS.INTENT, picked) })}
        onOther={(intentOther) => answer({ intentOther })}
      />
    </Stack>
  );
}
