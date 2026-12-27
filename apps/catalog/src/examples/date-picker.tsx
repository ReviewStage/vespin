import { DatePicker, dateOfDay } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const TODAY = dateOfDay("2026-10-20");
const PICKED = dateOfDay("2026-10-23");

function DatePickers(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="date-picker-day" title="One day picked">
        <DatePicker label="Date" defaultValue={PICKED} today={TODAY} />
      </CatalogSection>
      <CatalogSection id="date-picker-empty" title="No day picked">
        <DatePicker label="Date" today={TODAY} />
      </CatalogSection>
      <CatalogSection id="date-picker-earliest" title="No day before today">
        <DatePicker label="Date" defaultValue={PICKED} today={TODAY} min={TODAY} />
      </CatalogSection>
      <CatalogSection id="date-picker-disabled" title="Disabled">
        <DatePicker label="Date" defaultValue={TODAY} today={TODAY} disabled />
      </CatalogSection>
      <CatalogSection id="date-picker-error" title="Refused">
        <DatePicker label="Date" defaultValue={PICKED} today={TODAY} error="Pick a later day." />
      </CatalogSection>
    </>
  );
}

export const DATE_PICKER_EXAMPLE: Example = {
  id: "date-picker",
  title: "Date picker",
  Render: DatePickers,
};
