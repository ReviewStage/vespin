import { PRODUCT_NAME } from "@repo/features/product-name";
import { loadingWords } from "@repo/features/words";
import {
  BUTTON_VARIANT,
  Button,
  ErrorState,
  SETTINGS_ROW_DENSITY,
  SETTINGS_ROW_MARK_WIDTH,
  SETTINGS_SECTION_FRAME,
  SETTINGS_SKELETON_CONTROL,
  SettingsEmpty,
  SettingsLine,
  SettingsRow,
  type SettingsRowControl,
  type SettingsRowDensity,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsSection,
  SettingsSectionsSkeleton,
  Switch,
  TextArea,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useState } from "react";
import { CATALOG_FAILURE } from "../catalog-failure";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const KEY_ROW: SettingsRowSkeletonLayout = {
  described: false,
  mark: SETTINGS_ROW_MARK_WIDTH,
  controls: [SETTINGS_SKELETON_CONTROL.BUTTON],
};

const MEMBER_ROW: SettingsRowSkeletonLayout = {
  described: true,
  mark: "32px",
  controls: [SETTINGS_SKELETON_CONTROL.VALUE],
  end: [SETTINGS_SKELETON_CONTROL.MORE],
};

const EVERY_CONTROL: readonly SettingsRowSkeletonLayout[] = Object.values(
  SETTINGS_SKELETON_CONTROL,
).map((control) => ({ described: true, controls: [control] }));

function HeldSwitch({ label, control }: { label: string; control: SettingsRowControl }) {
  const [on, setOn] = useState(true);

  return (
    <Switch
      checked={on}
      label={label}
      describedBy={control["aria-describedby"]}
      aria-invalid={control["aria-invalid"]}
      onChange={setOn}
    />
  );
}

function SwitchRow({
  label,
  description,
  density,
}: {
  label: string;
  description?: string;
  density?: SettingsRowDensity;
}) {
  return (
    <SettingsRow label={label} description={description} density={density}>
      {(control) => <HeldSwitch label={label} control={control} />}
    </SettingsRow>
  );
}

function HeldTextArea() {
  const [text, setText] = useState("");

  return (
    <TextArea
      label="Prompt"
      rows={4}
      placeholder="Find the flakiest test in CI this week and fix it."
      value={text}
      onChange={setText}
    />
  );
}

function SettingsSections(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="settings-section-headed" title="Headed">
        <div className="catalog-settings">
          <SettingsSection title="General">
            <SwitchRow
              label="Launch at login"
              description={`${PRODUCT_NAME} opens with the Mac, in the menu bar.`}
            />
            <SwitchRow
              label="Show captions"
              description="Words the call hears stand under its video."
            />
            <SettingsRow label="Sign out">
              {() => <Button variant={BUTTON_VARIANT.OUTLINE}>Sign out</Button>}
            </SettingsRow>
          </SettingsSection>
        </div>
      </CatalogSection>
      <CatalogSection id="settings-section-captioned" title="Headed, with a caption">
        <div className="catalog-settings">
          <SettingsSection
            title="For everyone in Acme"
            caption="These change the app for every member and agent in Acme. Only admins can change them."
          >
            <SwitchRow
              label="Memory"
              description="Agents keep settled facts about how your team works."
            />
          </SettingsSection>
        </div>
      </CatalogSection>
      <CatalogSection id="settings-section-bare" title="No heading, one row">
        <div className="catalog-settings">
          <SettingsSection>
            <SwitchRow label="Play a sound when a run finishes" />
          </SettingsSection>
        </div>
      </CatalogSection>
      <CatalogSection id="settings-section-narrow" title="Narrower than 380px, long words">
        <div className="catalog-settings catalog-settings-narrow">
          <SettingsSection title="Agents that open pull requests against acme/a-repository-whose-name-runs-long">
            <SettingsRow
              label="Archive an agent's run once its pull request merges into the default branch"
              description="Runs whose branch merged stop showing in the sidebar."
            >
              {() => <Button variant={BUTTON_VARIANT.OUTLINE}>Choose repositories</Button>}
            </SettingsRow>
            <SwitchRow label="Notify me" />
          </SettingsSection>
        </div>
      </CatalogSection>
      <CatalogSection id="settings-section-frameless" title="No card, one text area">
        <div className="catalog-settings">
          <SettingsSection title="Prompt" frame={SETTINGS_SECTION_FRAME.NONE}>
            <HeldTextArea />
          </SettingsSection>
        </div>
      </CatalogSection>
      <CatalogSection id="settings-section-rows" title="Bare rows, in a surface that frames them">
        <div className="catalog-settings catalog-settings-narrow">
          <SettingsSection title="Lines" frame={SETTINGS_SECTION_FRAME.ROWS}>
            <SwitchRow label="Word wrap" density={SETTINGS_ROW_DENSITY.COMPACT} />
            <SwitchRow label="Line numbers" density={SETTINGS_ROW_DENSITY.COMPACT} />
          </SettingsSection>
          <SettingsSection title="Text" frame={SETTINGS_SECTION_FRAME.ROWS}>
            <SwitchRow label="Ligatures" density={SETTINGS_ROW_DENSITY.COMPACT} />
          </SettingsSection>
        </div>
      </CatalogSection>
      <CatalogSection id="settings-section-lines" title="Lines in the rows' place">
        <div className="catalog-settings">
          <SettingsSection title="Repositories">
            <SettingsLine>
              Run checks the agent's pushed branch out on this Mac and opens a terminal on it.
              Commands are kept on this Mac only.
            </SettingsLine>
            <SwitchRow label="acme/ledger" />
          </SettingsSection>
          <SettingsSection title="Members">
            <SettingsLine>
              <ErrorState failure={CATALOG_FAILURE} onRetry={() => undefined}>
                The members could not be read.
              </ErrorState>
            </SettingsLine>
          </SettingsSection>
        </div>
      </CatalogSection>
      <CatalogSection id="settings-section-empty" title="Nothing to list yet">
        <div className="catalog-settings">
          <SettingsSection
            title="Invitations"
            empty="No invitations yet"
            action={
              <Button variant={BUTTON_VARIANT.OUTLINE} icon={<GLYPH.ADD />}>
                Invite
              </Button>
            }
          />
          <SettingsSection title="Lines" frame={SETTINGS_SECTION_FRAME.ROWS} empty="No lines yet" />
          <SettingsEmpty>No memories match</SettingsEmpty>
        </div>
      </CatalogSection>
      <CatalogSection id="settings-section-reading" title="Placeholders while a read is out">
        <div className="catalog-settings">
          <SettingsSection title="API keys">
            <SettingsRowsSkeleton label={loadingWords("your keys")} rows={[KEY_ROW, KEY_ROW]} />
          </SettingsSection>
          <SettingsSection title="Members">
            <SettingsRowsSkeleton
              label={loadingWords("the members")}
              rows={[MEMBER_ROW, MEMBER_ROW]}
            />
          </SettingsSection>
          <SettingsSection title="Every control a row ends in">
            <SettingsRowsSkeleton label={loadingWords("the controls")} rows={EVERY_CONTROL} />
          </SettingsSection>
          <SettingsSectionsSkeleton
            label={loadingWords("the integrations")}
            sections={[
              { headed: false, rows: [MEMBER_ROW] },
              { headed: true, rows: [KEY_ROW, KEY_ROW, KEY_ROW] },
            ]}
          />
        </div>
      </CatalogSection>
    </>
  );
}

export const SETTINGS_SECTION_EXAMPLE: Example = {
  id: "settings-section",
  title: "Settings section",
  Render: SettingsSections,
};
