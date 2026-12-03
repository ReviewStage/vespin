import { ACT_KIND } from "@repo/host/acts";
import { selectAppSettingsView } from "@repo/host/app-state-reads";
import {
  APP_SETTING_SCHEMA,
  type OnboardingSurvey,
  onboardingSurveyFrom,
  onboardingSurveyStored,
  type SurveyDraft,
  sameSurveyAnswers,
  surveyDraftAnswered,
  surveyKept,
} from "@repo/settings";
import { actionRefused } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";

export interface Survey {
  readonly answers: SurveyDraft;
  readonly answered: boolean;
  readonly answer: (change: SurveyDraft) => void;
  readonly keep: () => void;
}

export function useSurvey(): Survey {
  const acts = useHostActs();
  const write = useWrite();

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
    void write(
      () =>
        acts[ACT_KIND.SETTING_UPDATE]({
          field: APP_SETTING_SCHEMA.onboardingSurvey.field,
          value: onboardingSurveyStored(keeping),
        }),
      { refused: actionRefused },
    ).then((went) => {
      if (!went && saving.current === keeping) saving.current = undefined;
    });
  };

  return {
    answers,
    answered,
    answer: (change) => setDraft({ ...answers, ...change }),
    keep,
  };
}
