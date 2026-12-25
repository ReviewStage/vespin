import {
  BUTTON_VARIANT,
  Button,
  FormField,
  GAP,
  Inline,
  LabeledRule,
  SEPARATOR_ORIENTATION,
  Separator,
  Stack,
  TextField,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function RuleLengths(): React.JSX.Element {
  return (
    <CatalogSection id="labeled-rule-lengths" title="Label lengths">
      <Stack gap={GAP.FIELD}>
        <LabeledRule>Today</LabeledRule>
        <LabeledRule>
          Everything below was written before this task moved to another repository, and its links
          still open the files as they stood on that day
        </LabeledRule>
      </Stack>
    </CatalogSection>
  );
}

function Separators(): React.JSX.Element {
  return (
    <CatalogSection id="separators" title="Between groups">
      <Stack gap={GAP.FIELD}>
        <Inline gap={GAP.CONTROL} wrap={false}>
          <Button>Edit</Button>
          <Separator orientation={SEPARATOR_ORIENTATION.VERTICAL} />
          <Button>Share</Button>
          <Separator orientation={SEPARATOR_ORIENTATION.VERTICAL} />
          <Button>Archive</Button>
        </Inline>
        <Separator />
      </Stack>
    </CatalogSection>
  );
}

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
  title: "Rules and separators",
  Render: () => (
    <>
      <LabeledRules />
      <RuleLengths />
      <Separators />
    </>
  ),
};
