import {
  Questionnaire,
  QuestionnaireChoice,
  QuestionnaireChoices,
  QuestionnaireItem,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const OPTIONS = [
  {
    label: "Retry 3 times over an hour",
    detail: "Most failures clear within the hour.",
    badge: "Recommended",
  },
  { label: "Retry once", detail: "Fails fast, pages sooner.", badge: undefined },
  { label: "Hold in the queue", detail: undefined, badge: undefined },
] as const;

function Held({
  multiple = false,
  disabled = false,
}: {
  multiple?: boolean;
  disabled?: boolean;
}): React.JSX.Element {
  const [picked, setPicked] = useState<readonly string[]>([OPTIONS[0].label]);

  const press = (label: string) => {
    const others = multiple ? picked.filter((each) => each !== label) : [];

    setPicked(picked.includes(label) ? others : [...others, label]);
  };

  return (
    <Questionnaire shortcuts="numbers" onSubmit={(event) => event.preventDefault()}>
      <QuestionnaireItem
        name="retries"
        multiple={multiple}
        role={multiple ? undefined : "radiogroup"}
        aria-label="Retries"
      >
        <QuestionnaireChoices>
          {OPTIONS.map(({ label, detail, badge }) => (
            <QuestionnaireChoice
              key={label}
              value={label}
              badge={badge}
              description={detail}
              checked={picked.includes(label)}
              disabled={disabled}
              onChange={() => press(label)}
              onClear={multiple ? undefined : () => press(label)}
            >
              {label}
            </QuestionnaireChoice>
          ))}
        </QuestionnaireChoices>
      </QuestionnaireItem>
    </Questionnaire>
  );
}

function Questionnaires(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="questionnaire-one" title="Pick one">
        <Held />
      </CatalogSection>
      <CatalogSection id="questionnaire-many" title="Pick any that apply">
        <Held multiple />
      </CatalogSection>
      <CatalogSection id="questionnaire-disabled" title="Unavailable while sending">
        <Held disabled />
      </CatalogSection>
      <CatalogSection id="questionnaire-narrow" title="Narrow column">
        <div className="catalog-narrow">
          <Held />
        </div>
      </CatalogSection>
    </>
  );
}

export const QUESTIONNAIRE_EXAMPLE: Example = {
  id: "questionnaire",
  title: "Questionnaire",
  Render: Questionnaires,
};
