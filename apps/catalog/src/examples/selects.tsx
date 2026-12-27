import { GAP, Select, type SelectOption, SelectTrigger, Stack } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const STYLES: readonly SelectOption[] = [
  { value: "check", label: "Check with me", description: "Every pull request waits for you" },
  { value: "balanced", label: "Balanced", description: "Background changes merge on green" },
  { value: "alone", label: "Autonomous", description: "Connect GitHub first", disabled: true },
];

const DAYS: readonly SelectOption[] = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map(
  (day) => ({ value: day, label: day }),
);

function Selects(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="select-field" title="With its label, hint, or error">
        <Stack gap={GAP.FIELD}>
          <Select label="Working style" options={STYLES} defaultValue="check" />
          <Select label="Day" hint="In your time zone" optional options={DAYS} />
          <Select label="Day" error="Pick a day" options={DAYS} />
        </Stack>
      </CatalogSection>
      <CatalogSection id="select-size" title="Its sizes">
        <Stack gap={GAP.FIELD}>
          <Select size="sm" aria-label="Small" options={DAYS} defaultValue="Monday" />
          <Select size="md" aria-label="Medium" options={DAYS} defaultValue="Monday" />
          <Select size="lg" aria-label="Large" options={DAYS} defaultValue="Monday" />
        </Stack>
      </CatalogSection>
      <CatalogSection id="select-trigger" title="Its field alone, opening another list">
        <SelectTrigger aria-label="Time zone: London" aria-haspopup="dialog">
          London
        </SelectTrigger>
      </CatalogSection>
      <CatalogSection id="select-off" title="Taking no press">
        <Stack gap={GAP.FIELD}>
          <Select disabled aria-label="Unavailable" options={DAYS} defaultValue="Monday" />
          <Select
            locked="Only an admin can change this"
            aria-label="Locked"
            options={DAYS}
            defaultValue="Monday"
          />
        </Stack>
      </CatalogSection>
    </>
  );
}

export const SELECTS_EXAMPLE: Example = { id: "selects", title: "Selects", Render: Selects };
