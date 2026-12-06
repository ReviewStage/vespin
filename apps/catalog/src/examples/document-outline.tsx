import {
  DocumentOutline,
  DocumentOutlineButton,
  OUTLINE_LEVEL,
  type OutlineHeading,
  Text,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const HEADINGS: readonly OutlineHeading[] = [
  { key: "context", words: "Context", level: OUTLINE_LEVEL.SECTION },
  { key: "goal", words: "Goal", level: OUTLINE_LEVEL.SECTION },
  { key: "approach", words: "Approach", level: OUTLINE_LEVEL.SECTION },
  { key: "schema", words: "Invite rows in the memberships table", level: OUTLINE_LEVEL.SUB },
  { key: "email", words: "The invite email", level: OUTLINE_LEVEL.SUB },
  { key: "testing", words: "Testing", level: OUTLINE_LEVEL.SECTION },
  { key: "questions", words: "Open questions", level: OUTLINE_LEVEL.SECTION },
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
