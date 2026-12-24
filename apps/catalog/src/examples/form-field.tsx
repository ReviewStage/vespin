import { type FieldControl, FormField, GAP, Stack, TextField } from "@repo/ui";
import { inputProblem } from "@repo/ui/reported-failure";
import { useState } from "react";
import { CATALOG_FAILURE } from "../catalog-failure";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const NAME_LIMIT = 24;

function CountedField(): React.JSX.Element {
  const [name, setName] = useState("Acme design systems Ltd");

  return (
    <FormField
      label="Workspace name"
      description="Everyone in the workspace sees it."
      count={{ length: name.length, limit: NAME_LIMIT }}
    >
      {(control) => (
        <TextField field={control} value={name} onChange={setName} maxLength={NAME_LIMIT} />
      )}
    </FormField>
  );
}

function SwappedField(): React.JSX.Element {
  const [name, setName] = useState("");

  return (
    <FormField
      label="Workspace name"
      requiredMark
      description="Everyone in the workspace sees it."
      error={inputProblem(name.trim() === "" ? "Give the workspace a name." : undefined)}
    >
      {(control) => <TextField field={control} value={name} onChange={setName} />}
    </FormField>
  );
}

function SampleInput({ control }: { control: FieldControl }): React.JSX.Element {
  const [name, setName] = useState("Acme");

  return <TextField field={control} value={name} onChange={setName} />;
}

function FormFields(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="field-states" title="States">
        <div className="catalog-column">
          <Stack gap={GAP.FIELD}>
            <FormField label="Workspace name">
              {(control) => <SampleInput control={control} />}
            </FormField>
            <FormField label="Workspace name" description="Everyone in the workspace sees it.">
              {(control) => <SampleInput control={control} />}
            </FormField>
            <FormField
              label="Workspace name"
              description="Everyone in the workspace sees it."
              error={{
                words: "A workspace by that name already exists.",
                failure: CATALOG_FAILURE,
              }}
            >
              {(control) => <SampleInput control={control} />}
            </FormField>
            <FormField
              label="Subject"
              description="The item's title in the Inbox; its first line where left empty."
              optional
            >
              {(control) => <SampleInput control={control} />}
            </FormField>
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection id="field-swapped" title="Error in the hint's place until filled">
        <div className="catalog-column">
          <SwappedField />
        </div>
      </CatalogSection>
      <CatalogSection id="field-counted" title="Counted near its limit">
        <div className="catalog-column">
          <CountedField />
        </div>
      </CatalogSection>
      <CatalogSection id="field-narrow" title="Narrow column, long words">
        <div className="catalog-narrow">
          <FormField
            label="The repository an automation's runs check out before they start"
            description="Pick one the workspace's GitHub installation can reach, or the runs start with no checkout at all."
            error={{
              words: "The installation no longer reaches acme/a-repository-whose-name-runs-long.",
              failure: CATALOG_FAILURE,
            }}
          >
            {(control) => <SampleInput control={control} />}
          </FormField>
        </div>
      </CatalogSection>
    </>
  );
}

export const FORM_FIELD_EXAMPLE: Example = {
  id: "form-field",
  title: "Form field",
  Render: FormFields,
};
