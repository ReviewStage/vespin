/**
 * labeled-rule.tsx -- a hairline with its words at its middle, parting a form's prefill from the fields filled by hand.
 */

import {
  BUTTON_VARIANT,
  Button,
  FormField,
  GAP,
  Inline,
  LabeledRule,
  Stack,
  TextField,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function LabeledRules(): React.JSX.Element {
  const [source, setSource] = useState("");
  const [name, setName] = useState("");

  return (
    <CatalogSection id="labeled-rule" title="Prefill or fill in by hand">
      <Stack gap={GAP.FIELD}>
        <FormField label="Paste a link to prefill">
          {(field) => (
            <Inline gap={GAP.CONTROL} wrap={false} growFirst>
              <TextField field={field} value={source} onChange={setSource} />
              <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => setName(source)}>
                Fill
              </Button>
            </Inline>
          )}
        </FormField>
        <LabeledRule>or fill it in yourself</LabeledRule>
        <FormField label="Name">
          {(field) => <TextField field={field} value={name} onChange={setName} />}
        </FormField>
      </Stack>
    </CatalogSection>
  );
}

export const LABELED_RULE_EXAMPLE: Example = {
  id: "labeled-rule",
  title: "Labeled rule",
  Render: LabeledRules,
};
