import { DecisionActions, type DecisionAnswer, DecisionDone, DecisionState } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const RUN: readonly DecisionAnswer[] = [
  { value: "approve", label: "Approve", note: "Recommended" },
  { value: "decline", label: "Decline" },
];

const WITHDRAW: readonly DecisionAnswer[] = [
  { value: "sender", label: "The sender", detail: "Admins can't touch someone else's invite." },
  { value: "both", label: "Both", detail: "The sender, or any admin.", note: "Recommended" },
];

function Held({
  legend,
  answers,
  numbered,
  many,
}: {
  legend: string;
  answers: readonly DecisionAnswer[];
  numbered?: boolean;
  many?: boolean;
}): React.JSX.Element {
  const [value, setValue] = useState<readonly string[]>([]);

  return (
    <DecisionActions
      legend={legend}
      answers={answers}
      value={value}
      numbered={numbered}
      many={many}
      onChange={setValue}
    />
  );
}

function DecisionInbox(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="decision-inbox-two" title="Two answers">
        <Held legend="Run the migration?" answers={RUN} />
      </CatalogSection>
      <CatalogSection id="decision-inbox-details" title="Answers with details, numbered">
        <Held legend="Who can withdraw an invite?" answers={WITHDRAW} numbered />
      </CatalogSection>
      <CatalogSection id="decision-inbox-many" title="Several answers">
        <Held legend="Where should it ship?" answers={RUN} many />
      </CatalogSection>
      <CatalogSection id="decision-inbox-states" title="States">
        <DecisionState>Needs you</DecisionState>
        <DecisionState clear>Answered</DecisionState>
      </CatalogSection>
      <CatalogSection id="decision-inbox-done" title="Answered">
        <DecisionDone>Approve</DecisionDone>
      </CatalogSection>
    </>
  );
}

export const DECISION_INBOX_EXAMPLE: Example = {
  id: "decision-inbox",
  title: "Decision inbox",
  Render: DecisionInbox,
};
