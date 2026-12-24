import { ALIGN, CHECKBOX_VARIANT, Checkbox, type CheckboxProps, GAP, Stack } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function Held({
  start = false,
  ...box
}: Omit<CheckboxProps, "checked" | "onChange"> & { start?: boolean }): React.JSX.Element {
  const [checked, setChecked] = useState(start);

  return (
    <Checkbox {...box} checked={checked} onChange={(event) => setChecked(event.target.checked)} />
  );
}

const ALERTS = ["Mentions", "Approvals", "Weekly summary"] as const;

function SelectAll(): React.JSX.Element {
  const [chosen, setChosen] = useState<readonly string[]>(["Mentions"]);
  const every = chosen.length === ALERTS.length;

  return (
    <Stack gap={GAP.CONTROL} align={ALIGN.START}>
      <Checkbox
        label="Every alert"
        checked={every}
        indeterminate={chosen.length > 0 && !every}
        onChange={(event) => setChosen(event.target.checked ? ALERTS : [])}
      />
      {ALERTS.map((alert) => (
        <Checkbox
          key={alert}
          label={alert}
          checked={chosen.includes(alert)}
          onChange={(event) =>
            setChosen(
              event.target.checked ? [...chosen, alert] : chosen.filter((kept) => kept !== alert),
            )
          }
        />
      ))}
    </Stack>
  );
}

function Checkboxes(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="checkbox-states" title="States">
        <Stack gap={GAP.CONTROL} align={ALIGN.START}>
          <Held label="Include my name and email" />
          <Held start label="Archive runs that succeed" />
          <Checkbox
            label="Every server, some chosen"
            checked={false}
            indeterminate
            readOnly
            onChange={() => undefined}
          />
          <Checkbox label="Unavailable while sending" checked disabled onChange={() => undefined} />
        </Stack>
      </CatalogSection>
      <CatalogSection id="checkbox-select-all" title="Select all, mixed while some are chosen">
        <SelectAll />
      </CatalogSection>
      <CatalogSection id="checkbox-wordless" title="Without words, a task list's markers">
        <Stack gap={GAP.CONTROL} align={ALIGN.START}>
          <Held aria-label="Send the invite" />
          <Checkbox aria-label="Pick a date" checked disabled onChange={() => undefined} />
        </Stack>
      </CatalogSection>
      <CatalogSection id="checkbox-description" title="A second line, and an error">
        <Stack gap={GAP.CONTROL} align={ALIGN.START}>
          <Held start label="Weekly summary" description="Sent on Mondays at 9:00." />
          <Held label="I have read the terms" error="Accept the terms to continue." />
        </Stack>
      </CatalogSection>
      <CatalogSection id="checkbox-card" title="Cards, pressed anywhere">
        <div className="catalog-narrow">
          <Stack gap={GAP.CONTROL}>
            <Held
              start
              variant={CHECKBOX_VARIANT.CARD}
              label="Pull requests"
              description="Opened, reviewed and merged."
            />
            <Held
              variant={CHECKBOX_VARIANT.CARD}
              label="Deployments"
              description="Every production release."
            />
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection id="checkbox-narrow" title="Narrow column, long words">
        <div className="catalog-narrow">
          <Held
            start
            label="Send the transcript of this call, its description, and the screenshots attached to it with the report"
          />
        </div>
      </CatalogSection>
    </>
  );
}

export const CHECKBOXES_EXAMPLE: Example = {
  id: "checkboxes",
  title: "Checkboxes",
  Render: Checkboxes,
};
