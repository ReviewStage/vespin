import { PRODUCT_NAME } from "@repo/features/product-name";
import { AnswerFold, GAP, Stack } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function AnswerFoldsExample(): React.JSX.Element {
  return (
    <CatalogSection id="answer-folds" title="Questions whose answers stay in the page while folded">
      <Stack gap={GAP.NONE}>
        <AnswerFold anchor="catalog-what" question={`What is ${PRODUCT_NAME}?`}>
          <p>A workspace where a team and its coding agents work through tasks.</p>
        </AnswerFold>
        <AnswerFold anchor="catalog-install" question="How do I install it?">
          <ul>
            <li>Download the Mac app.</li>
            <li>Or sign in on the web.</li>
          </ul>
        </AnswerFold>
      </Stack>
    </CatalogSection>
  );
}

export const ANSWER_FOLDS_EXAMPLE: Example = {
  id: "answer-folds",
  title: "Answer folds",
  Render: AnswerFoldsExample,
};
