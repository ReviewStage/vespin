import { DocumentOutline, DocumentOutlineButton, type OutlineHeading, Text } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const HEADINGS: readonly OutlineHeading[] = [
  { key: "context", words: "Context", level: 2 },
  { key: "goal", words: "Goal", level: 2 },
  { key: "approach", words: "Approach", level: 2 },
  { key: "schema", words: "Invite rows in the memberships table", level: 3 },
  { key: "token", words: "The token", level: 4 },
  { key: "email", words: "The invite email", level: 3 },
  { key: "later", words: "Later", level: 1 },
  { key: "testing", words: "Testing", level: 2 },
  { key: "questions", words: "Open questions", level: 2 },
];

const LABEL = "Sections";

function wordsOf(key: string | undefined): string {
  return HEADINGS.find((heading) => heading.key === key)?.words ?? "nothing yet";
}

function DocumentOutlines(): React.JSX.Element {
  const [current, setCurrent] = useState<string | undefined>("email");

  return (
    <>
      <CatalogSection id="document-outline-margin" title="In the margin">
        <div className="catalog-frame">
          <DocumentOutline
            headings={HEADINGS}
            current={current}
            label={LABEL}
            fold={{ defaultOpen: true }}
            onJump={setCurrent}
          />
          <Text>Jumped to {wordsOf(current)}</Text>
        </div>
      </CatalogSection>
      <CatalogSection id="document-outline-button" title="Folded to a toolbar button">
        <div className="catalog-frame">
          <DocumentOutlineButton
            headings={HEADINGS}
            current={current}
            label={LABEL}
            onJump={setCurrent}
          />
        </div>
      </CatalogSection>
    </>
  );
}

export const DOCUMENT_OUTLINE_EXAMPLE: Example = {
  id: "document-outline",
  title: "Document outline",
  Render: DocumentOutlines,
};
