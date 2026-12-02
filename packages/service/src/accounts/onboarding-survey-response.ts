import {
  type OnboardingSurvey,
  SURVEY_INTENT_LABEL,
  SURVEY_OTHER,
  SURVEY_QUESTION,
  SURVEY_REFERRAL_LABEL,
  SURVEY_ROLE_LABEL,
} from "@repo/settings";
import type { Effect } from "effect";
import { recordSurveyResponse, type SurveyAnswer } from "../events/server-events.js";

const ONBOARDING_SURVEY = {
  ID: "01a1bc2c-e85a-0000-cff1-9061c31dd971",
  NAME: "Onboarding",
  REFERRAL: {
    ID: "e1bfce32-292a-4a8c-a63c-751003d06501",
    RESPONSE_KEY: "$survey_response_e1bfce32-292a-4a8c-a63c-751003d06501",
  },
  ROLE: {
    ID: "977afcf0-6d7b-4b69-a758-3e8487161ea1",
    RESPONSE_KEY: "$survey_response_977afcf0-6d7b-4b69-a758-3e8487161ea1",
  },
  INTENT: {
    ID: "b5f283ca-a870-4fc9-ae2a-a0b673b4fda0",
    RESPONSE_KEY: "$survey_response_b5f283ca-a870-4fc9-ae2a-a0b673b4fda0",
  },
} as const;

function wordsOf<Value extends string>(
  labels: Readonly<Record<Value, string>>,
  answer: Value,
  other: string | undefined,
): string {
  return answer === SURVEY_OTHER && other !== undefined ? other : labels[answer];
}

function responsesOf<Value extends string>(
  labels: Readonly<Record<Value, string>>,
  answers: readonly Value[] | undefined,
  other: string | undefined,
): readonly string[] | undefined {
  return answers?.map((answer) => wordsOf(labels, answer, other));
}

export function onboardingSurveyAnswered(
  userId: string,
  survey: OnboardingSurvey,
): Effect.Effect<void> {
  const answers: readonly SurveyAnswer[] = [
    {
      id: ONBOARDING_SURVEY.REFERRAL.ID,
      responseKey: ONBOARDING_SURVEY.REFERRAL.RESPONSE_KEY,
      question: SURVEY_QUESTION.REFERRAL,
      response: responsesOf(SURVEY_REFERRAL_LABEL, survey.referral, survey.referralOther),
    },
    {
      id: ONBOARDING_SURVEY.ROLE.ID,
      responseKey: ONBOARDING_SURVEY.ROLE.RESPONSE_KEY,
      question: SURVEY_QUESTION.ROLE,
      response: responsesOf(SURVEY_ROLE_LABEL, survey.role, survey.roleOther),
    },
    {
      id: ONBOARDING_SURVEY.INTENT.ID,
      responseKey: ONBOARDING_SURVEY.INTENT.RESPONSE_KEY,
      question: SURVEY_QUESTION.INTENT,
      response: responsesOf(SURVEY_INTENT_LABEL, survey.intent, survey.intentOther),
    },
  ];

  return recordSurveyResponse({
    userId,
    surveyId: ONBOARDING_SURVEY.ID,
    surveyName: ONBOARDING_SURVEY.NAME,
    answers,
  });
}
