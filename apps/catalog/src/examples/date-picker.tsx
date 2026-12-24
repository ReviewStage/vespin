import { DatePicker } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const TODAY = "2026-10-20";

function Picker({
  from,
  earliest,
}: {
  from: string | undefined;
  earliest?: string;
}): React.JSX.Element {
  const [day, setDay] = useState(from);

  return (
    <DatePicker label="Date" value={day} today={TODAY} earliest={earliest} onChange={setDay} />
  );
}

function DatePickers(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="date-picker-day" title="One day picked">
        <Picker from="2026-10-23" />
      </CatalogSection>
      <CatalogSection id="date-picker-empty" title="No day picked">
        <Picker from={undefined} />
      </CatalogSection>
      <CatalogSection id="date-picker-earliest" title="No day before today">
        <Picker from="2026-10-23" earliest={TODAY} />
      </CatalogSection>
      <CatalogSection id="date-picker-disabled" title="Disabled">
        <DatePicker label="Date" value={TODAY} today={TODAY} disabled onChange={() => {}} />
      </CatalogSection>
    </>
  );
}

export const DATE_PICKER_EXAMPLE: Example = {
  id: "date-picker",
  title: "Date picker",
  Render: DatePickers,
};
