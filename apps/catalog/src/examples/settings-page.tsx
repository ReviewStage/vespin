import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  BackButton,
  BUTTON_VARIANT,
  Button,
  EmptyState,
  MoreButton,
  PlugIcon,
  SETTINGS_PAGE_LOOK,
  SETTINGS_PAGE_WIDTH,
  SETTINGS_SECTION_FRAME,
  SettingsPage,
  SettingsPageAction,
  SettingsPageColumn,
  SettingsRow,
  SettingsSection,
  Switch,
  TOOLBAR_LOOK,
  type ToolbarLook,
} from "@repo/ui";
import {
  createDataTableColumnHelper,
  DATA_TABLE_COLUMN_KIND,
  DATA_TABLE_MIN_WIDTH,
  DataTable,
} from "@repo/ui/data-table";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function HeldSwitch({ label, describedBy }: { label: string; describedBy: string | undefined }) {
  const [on, setOn] = useState(true);

  return <Switch checked={on} label={label} describedBy={describedBy} onChange={setOn} />;
}

function SwitchRow({ label, description }: { label: string; description?: string }) {
  return (
    <SettingsRow label={label} description={description}>
      {(control) => <HeldSwitch label={label} describedBy={control["aria-describedby"]} />}
    </SettingsRow>
  );
}

function Page({ title, look }: { title: string; look?: ToolbarLook }): React.JSX.Element {
  return (
    <SettingsPage
      title={title}
      look={look}
      lead={
        look === TOOLBAR_LOOK.PHONE ? (
          <BackButton label="Settings" place="settings" onBack={() => undefined} />
        ) : undefined
      }
      actions={
        look === TOOLBAR_LOOK.PHONE ? (
          <MoreButton thing={title} onClick={() => undefined} />
        ) : (
          <Button variant={BUTTON_VARIANT.QUIET}>Reset</Button>
        )
      }
    >
      <SettingsSection title="General">
        <SwitchRow
          label="Launch at login"
          description={`${PRODUCT_NAME} opens with the Mac, in the menu bar.`}
        />
        <SwitchRow
          label="Show captions"
          description="Words the call hears stand under its video."
        />
      </SettingsSection>
      <SettingsSection title="Agents">
        <SwitchRow
          label="Archive a run once its pull request merges"
          description="Runs whose branch merged stop showing in the sidebar."
        />
        <SettingsRow label="Repositories">
          {() => <Button variant={BUTTON_VARIANT.OUTLINE}>Choose repositories</Button>}
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="Notifications">
        <SwitchRow label="Play a sound when a run finishes" />
        <SwitchRow label="Notify me when a run needs an answer" />
      </SettingsSection>
      <SettingsSection title="Account">
        <SettingsRow label="Sign out" description="dev@example.com">
          {() => <Button variant={BUTTON_VARIANT.OUTLINE}>Sign out</Button>}
        </SettingsRow>
      </SettingsSection>
    </SettingsPage>
  );
}

function ActionPage(): React.JSX.Element {
  return (
    <SettingsPage title="Cloud environment">
      <SettingsPageAction>
        <Button variant={BUTTON_VARIANT.PRIMARY}>Set up with agent</Button>
      </SettingsPageAction>
      <SettingsSection title="Sandbox">
        <SwitchRow label="Keep sandboxes warm" description="Agents start sooner." />
      </SettingsSection>
    </SettingsPage>
  );
}

interface Note {
  readonly id: string;
  readonly words: string;
  readonly savedBy: string;
  readonly recalls: number;
  readonly last: string;
}

const NOTES: readonly Note[] = [
  {
    id: "deploys",
    words: "Deployments go out from the release branch, and a hotfix is cherry-picked onto it.",
    savedBy: "Ship the release notes",
    recalls: 42,
    last: "2 hours ago",
  },
  {
    id: "tests",
    words: "The store tests run against an in-memory database, so they need no server.",
    savedBy: "Audit the test suite",
    recalls: 7,
    last: "Yesterday",
  },
];

const noteColumn = createDataTableColumnHelper<Note>();

const NOTE_COLUMNS = noteColumn.columns([
  noteColumn.accessor((note) => note.words, {
    id: "words",
    header: "Note",
    meta: { kind: DATA_TABLE_COLUMN_KIND.PROSE },
    sortFn: "text",
  }),
  noteColumn.accessor((note) => note.savedBy, {
    id: "savedBy",
    header: "Saved by",
    sortFn: "text",
  }),
  noteColumn.accessor((note) => note.recalls, {
    id: "recalls",
    header: "Recalls",
    meta: { kind: DATA_TABLE_COLUMN_KIND.NUMERIC },
    sortFn: "basic",
    sortDescFirst: true,
  }),
  noteColumn.display({ id: "last", header: "Last recalled", cell: ({ row }) => row.original.last }),
]);

function SettingsPages(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="settings-page-wide" title="A page that scrolls">
        <div className="catalog-settings-frame">
          <Page title="General" />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-page-narrow" title="Narrower than 480px, a long title">
        <div className="catalog-settings-frame catalog-settings-frame-narrow">
          <Page title="Agents and their pull requests" />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-page-phone" title="On a phone, its actions ending the bar">
        <div className="catalog-settings-frame catalog-settings-frame-narrow">
          <Page title="General" look={TOOLBAR_LOOK.PHONE} />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-page-action" title="A page's own action in its header">
        <div className="catalog-settings-frame">
          <ActionPage />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-page-action-narrow" title="Its action wrapping under the title">
        <div className="catalog-settings-frame catalog-settings-frame-narrow">
          <ActionPage />
        </div>
      </CatalogSection>
      <CatalogSection id="settings-page-empty" title="An empty state filling the page">
        <div className="catalog-settings-frame">
          <SettingsPage title="Experimental">
            <EmptyState icon={<PlugIcon />}>Nothing to try out right now.</EmptyState>
          </SettingsPage>
        </div>
      </CatalogSection>
      <CatalogSection id="settings-page-dialog-look" title="A page's column in a dialog's look">
        <div className="catalog-settings-frame">
          <SettingsPageColumn
            title="People"
            look={SETTINGS_PAGE_LOOK.DIALOG}
            actions={<Button variant={BUTTON_VARIANT.QUIET}>Reset</Button>}
          >
            <SettingsSection title="Followers">
              <SwitchRow label="You" description="Let this Manager use my machines" />
              <SwitchRow label="Alan Turing" description="Let this Manager use my machines" />
            </SettingsSection>
          </SettingsPageColumn>
        </div>
      </CatalogSection>
      <CatalogSection
        id="settings-page-wide-measure"
        title="At the wide measure, a table of records"
      >
        <div className="catalog-settings-frame catalog-settings-frame-wide">
          <SettingsPage title="Notes" width={SETTINGS_PAGE_WIDTH.WIDE}>
            <SettingsSection frame={SETTINGS_SECTION_FRAME.NONE}>
              <DataTable
                label="Notes"
                columns={NOTE_COLUMNS}
                rows={NOTES}
                getRowId={(note) => note.id}
                empty=""
                minWidth={DATA_TABLE_MIN_WIDTH.WIDE}
              />
            </SettingsSection>
          </SettingsPage>
        </div>
      </CatalogSection>
    </>
  );
}

export const SETTINGS_PAGE_EXAMPLE: Example = {
  id: "settings-page",
  title: "Settings page",
  Render: SettingsPages,
};
