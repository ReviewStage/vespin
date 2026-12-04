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
  type SurveyIntent,
  type SurveyReferral,
  type SurveyRole,
  sameSurveyAnswers,
  surveyDraftAnswered,
  surveyInOfferedOrder,
  surveyKept,
} from "@repo/settings";
import {
  CHOICE_LOOK,
  CHOICE_SELECT,
  ChoiceList,
  type ChoiceOption,
  FormField,
  GAP,
  Stack,
  TextField,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { appStateQuery, selectAppSettingsView } from "../use-app-state.js";

const REFERRALS: readonly ChoiceOption<SurveyReferral>[] = SURVEY_OPTIONS.REFERRAL;
const ROLES: readonly ChoiceOption<SurveyRole>[] = SURVEY_OPTIONS.ROLE;
const INTENTS: readonly ChoiceOption<SurveyIntent>[] = SURVEY_OPTIONS.INTENT;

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
  options: readonly ChoiceOption<Value>[];
  value: readonly Value[];
  other: string | undefined;
  onPick: (picked: readonly Value[]) => void;
  onOther: (words: string) => void;
}): React.JSX.Element {
  return (
    <Stack gap={GAP.TIGHT}>
      <FormField label={label}>
        {(control) => (
          <ChoiceList
            legend={label}
            describedBy={control["aria-describedby"]}
            options={options}
            select={CHOICE_SELECT.MANY}
            value={value}
            look={CHOICE_LOOK.PILL}
            onChange={onPick}
          />
        )}
      </FormField>
      {value.some((picked) => picked === SURVEY_OTHER) ? (
        <ReplayMask>
          <TextField
            label={`${label} Other`}
            value={other ?? ""}
            placeholder="Tell us more"
            maxLength={SURVEY_OTHER_MAX_CHARS}
            autoFocus
            onChange={onOther}
          />
        </ReplayMask>
      ) : null}
    </Stack>
  );
}

export function useSurvey(): Survey {
  const { mutate: updateSetting } = useMutation(actMutation(ACT_KIND.SETTING_UPDATE));

  const stored = onboardingSurveyFrom(
    useQuery({ ...appStateQuery, select: selectAppSettingsView }).data?.onboardingSurvey,
  );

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
        options={REFERRALS}
        value={answers.referral ?? []}
        other={answers.referralOther}
        onPick={(picked) => answer({ referral: surveyInOfferedOrder(REFERRALS, picked) })}
        onOther={(referralOther) => answer({ referralOther })}
      />
      <Question
        label={SURVEY_QUESTION.ROLE}
        options={ROLES}
        value={answers.role ?? []}
        other={answers.roleOther}
        onPick={(picked) => answer({ role: surveyInOfferedOrder(ROLES, picked) })}
        onOther={(roleOther) => answer({ roleOther })}
      />
      <Question
        label={SURVEY_QUESTION.INTENT}
        options={INTENTS}
        value={answers.intent ?? []}
        other={answers.intentOther}
        onPick={(picked) => answer({ intent: surveyInOfferedOrder(INTENTS, picked) })}
        onOther={(intentOther) => answer({ intentOther })}
      />
    </Stack>
  );
}
