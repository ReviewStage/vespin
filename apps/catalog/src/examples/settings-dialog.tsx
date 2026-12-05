import {
  BUTTON_VARIANT,
  Button,
  EmptyState,
  Inline,
  PlusIcon,
  SettingsDialog,
  type SettingsDialogSection,
  SettingsRow,
  SettingsRowValue,
  SettingsSection,
  Switch,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const SECTION = {
  GENERAL: "general",
  PEOPLE: "people",
  AUTOMATIONS: "automations",
  MEMORY: "memory",
} as const;

type Section = (typeof SECTION)[keyof typeof SECTION];

const SECTIONS: readonly SettingsDialogSection<Section>[] = [
  { id: SECTION.GENERAL, title: "General", icon: <GLYPH.SETTINGS /> },
  { id: SECTION.PEOPLE, title: "People", icon: <GLYPH.PEOPLE /> },
  { id: SECTION.AUTOMATIONS, title: "Automations", icon: <GLYPH.AUTOMATION /> },
  { id: SECTION.MEMORY, title: "Memory", icon: <GLYPH.MEMORY /> },
];

function HeldSwitch({
  label,
  on: initial,
  describedBy,
}: {
  label: string;
  on: boolean;
  describedBy: string | undefined;
}): React.JSX.Element {
  const [on, setOn] = useState(initial);

  return <Switch checked={on} label={label} describedBy={describedBy} onChange={setOn} />;
}

function SwitchRow({
  label,
  description,
  on = true,
}: {
  label: string;
  description?: string;
  on?: boolean;
}): React.JSX.Element {
  return (
    <SettingsRow label={label} description={description}>
      {(control) => <HeldSwitch label={label} on={on} describedBy={control["aria-describedby"]} />}
    </SettingsRow>
  );
}

function ValueRow({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <SettingsRow label={label}>{() => <SettingsRowValue>{value}</SettingsRowValue>}</SettingsRow>
  );
}

function SectionBody({ section }: { section: Section }): React.JSX.Element {
  switch (section) {
    case SECTION.GENERAL:
      return (
        <>
          <SettingsSection>
            <ValueRow label="Name" value="Release Manager" />
            <ValueRow label="Model" value="Opus 5.5" />
            <ValueRow label="Repository" value="acme/web" />
          </SettingsSection>
          <SettingsSection>
            <SettingsRow label="Archive" description="It stops and leaves the sidebar.">
              {() => <Button variant={BUTTON_VARIANT.OUTLINE}>Archive</Button>}
            </SettingsRow>
            <SettingsRow label="Delete" description="Its conversation goes for good.">
              {() => <Button variant={BUTTON_VARIANT.DANGER}>Delete</Button>}
            </SettingsRow>
          </SettingsSection>
        </>
      );
    case SECTION.PEOPLE:
      return (
        <SettingsSection
          title="Followers"
          caption="It can use their Macs if they let it."
          action={
            <Button variant={BUTTON_VARIANT.OUTLINE} icon={<PlusIcon />}>
              Add person
            </Button>
          }
        >
          <SwitchRow label="You" description="Let this Manager use my machines" />
          <SettingsRow label="Grace Hopper" description="Owner">
            {() => <SettingsRowValue>Always</SettingsRowValue>}
          </SettingsRow>
          <SwitchRow
            label="Alan Turing"
            description="Let this Manager use my machines"
            on={false}
          />
        </SettingsSection>
      );
    case SECTION.AUTOMATIONS:
      return <EmptyState icon={<GLYPH.AUTOMATION />}>No automations run here yet.</EmptyState>;
    case SECTION.MEMORY:
      return (
        <SettingsSection title="Its own">
          <ValueRow label="Releases go out from the release branch." value="12 recalls" />
          <ValueRow label="A hotfix is cherry-picked onto it." value="3 recalls" />
        </SettingsSection>
      );
  }
}

function LoadedDialog(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<Section>(SECTION.GENERAL);

  return (
    <>
      <Button variant={BUTTON_VARIANT.OUTLINE} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Manager settings…
      </Button>
      <SettingsDialog
        open={open}
        title="Release Manager"
        sections={SECTIONS}
        current={section}
        onChoose={setSection}
        onDismiss={() => setOpen(false)}
      >
        <SectionBody section={section} />
      </SettingsDialog>
    </>
  );
}

function SettingsDialogs(): React.JSX.Element {
  return (
    <CatalogSection id="settings-dialog-states" title="Settings dialog">
      <Inline>
        <LoadedDialog />
      </Inline>
    </CatalogSection>
  );
}

export const SETTINGS_DIALOG_EXAMPLE: Example = {
  id: "settings-dialog",
  title: "Settings dialog",
  Render: SettingsDialogs,
};
