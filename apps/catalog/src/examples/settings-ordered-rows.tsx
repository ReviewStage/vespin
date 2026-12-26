import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  HarnessMark,
  MoreButton,
  PROGRESS_TONE,
  type ProgressTone,
  SETTINGS_ROW_STATE,
  SettingsOrderedRows,
  SettingsRow,
  SettingsRowAction,
  SettingsRowMark,
  SettingsRowMeter,
  SettingsRowStateLine,
  SettingsSection,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

interface Plan {
  readonly id: string;
  readonly name: string;
  readonly state?: string;
  readonly limited?: boolean;
  readonly meter?: { readonly value: number; readonly tone: ProgressTone };
  readonly offer?: string;
}

const CODEX = <HarnessMark provider={MODEL_PROVIDER.OPENAI} />;

const PLANS: readonly Plan[] = [
  {
    id: "work",
    name: "ana@work.example",
    limited: true,
    meter: { value: 100, tone: PROGRESS_TONE.ATTENTION },
    offer: "Use reset",
  },
  {
    id: "personal",
    name: "ana.personal@example.com",
    meter: { value: 42, tone: PROGRESS_TONE.WORKING },
  },
  { id: "side", name: "ana@sideproject.example", state: "Ready" },
  { id: "key", name: "API key · sk-proj-…a91F", state: "Ready" },
];

function PlanRow({ name, state, limited = false, meter, offer }: Plan): React.JSX.Element {
  return (
    <SettingsRow
      leading={<SettingsRowMark>{CODEX}</SettingsRowMark>}
      label={name}
      description={
        <>
          {state === undefined ? null : (
            <SettingsRowStateLine
              state={limited ? SETTINGS_ROW_STATE.ATTENTION : SETTINGS_ROW_STATE.PLAIN}
            >
              {state}
            </SettingsRowStateLine>
          )}
          {meter === undefined ? null : <SettingsRowMeter value={meter.value} tone={meter.tone} />}
          {offer === undefined ? null : (
            <SettingsRowAction>
              <Button variant={BUTTON_VARIANT.OUTLINE} size={BUTTON_SIZE.COMPACT}>
                {offer}
              </Button>
            </SettingsRowAction>
          )}
        </>
      }
      end={() => <MoreButton thing={name} />}
    />
  );
}

function HeaderRow(): React.JSX.Element {
  return (
    <SettingsRow leading={<SettingsRowMark>{CODEX}</SettingsRowMark>} label="Codex">
      {() => <Button variant={BUTTON_VARIANT.OUTLINE}>Add</Button>}
    </SettingsRow>
  );
}

function SettingsOrderedRowsExample(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="settings-ordered-rows" title="Several rows, each dragged by its grip">
        <SettingsSection title="Codex">
          <HeaderRow />
          <SettingsOrderedRows
            label="Codex"
            onPointerDown={() => undefined}
            rows={PLANS.map((plan) => ({ key: plan.id, row: <PlanRow {...plan} /> }))}
          />
        </SettingsSection>
      </CatalogSection>
      <CatalogSection id="settings-ordered-rows-one" title="One row, with nowhere to go">
        <SettingsSection title="Codex">
          <HeaderRow />
          <SettingsOrderedRows
            label="Codex"
            onPointerDown={() => undefined}
            rows={[
              { key: "work", row: <PlanRow id="work" name="ana@work.example" state="Ready" /> },
            ]}
          />
        </SettingsSection>
      </CatalogSection>
    </>
  );
}

export const SETTINGS_ORDERED_ROWS_EXAMPLE: Example = {
  id: "settings-ordered-rows",
  title: "Settings ordered rows",
  Render: SettingsOrderedRowsExample,
};
