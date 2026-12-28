import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import {
  BackButton,
  Badge,
  BUTTON_VARIANT,
  Button,
  ComposeIcon,
  FoldingButton,
  NOT_FOUND_THING,
  NotFound,
  TOOLBAR_INSET,
  TOOLBAR_LOOK,
  Toolbar,
  ToolbarBadge,
} from "@repo/ui";
import { ClockIcon, GLYPH } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function stay(): void {}

function NewAutomation(): React.JSX.Element {
  return (
    <Button variant={BUTTON_VARIANT.PRIMARY} onClick={stay}>
      New automation
    </Button>
  );
}

function TitlePressBar({ trailed = false }: { trailed?: boolean }): React.JSX.Element {
  const [open, setOpen] = useState(false);

  return (
    <Toolbar
      title={trailed ? "Daily standup · Nov 8, 7:30" : "Teammate invitations"}
      titlePress={{ open, label: "Task details", onPress: () => setOpen((was) => !was) }}
      trail={
        trailed
          ? [
              { label: "Automations", icon: <GLYPH.AUTOMATION />, onPress: stay },
              { label: "Daily standup", icon: <ClockIcon />, onPress: stay },
            ]
          : undefined
      }
    />
  );
}

function RenamedTitleBar(): React.JSX.Element {
  const [name, setName] = useState("Teammate invitations");
  const [editing, setEditing] = useState(true);

  return (
    <Toolbar
      title={name}
      titlePress={{ open: false, label: "Task details", onPress: () => setEditing(true) }}
      titleEdit={
        editing
          ? {
              label: "Task name",
              maxLength: 120,
              onEnd: ({ value }) => {
                setEditing(false);

                if (value !== undefined) setName(value);
              },
            }
          : undefined
      }
    />
  );
}

function Toolbars(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="toolbar-title" title="A title and actions">
        <Toolbar title="Automations" actions={<NewAutomation />} />
      </CatalogSection>
      <CatalogSection id="toolbar-title-press" title="A title that opens what it names">
        <TitlePressBar />
      </CatalogSection>
      <CatalogSection
        id="toolbar-trail-title-press"
        title="A title that opens what it names, ending its trail"
      >
        <TitlePressBar trailed />
      </CatalogSection>
      <CatalogSection id="toolbar-title-edit" title="A title renamed where it stands">
        <RenamedTitleBar />
      </CatalogSection>
      <CatalogSection id="toolbar-lead" title="Led by a way back, a tag after the title">
        <Toolbar
          lead={
            <BackButton
              label="Inbox"
              place="inbox"
              onBack={stay}
              keys={commandKeys(APP_COMMAND.BACK)}
            />
          }
          title="New thread"
          tag={<ToolbarBadge>Experiment</ToolbarBadge>}
          actions={
            <Button variant={BUTTON_VARIANT.QUIET} onClick={stay}>
              Discard
            </Button>
          }
        />
      </CatalogSection>
      <CatalogSection id="toolbar-column" title="A control at the column's own edge">
        <Toolbar
          start={TOOLBAR_INSET.COLUMN}
          lead={
            <BackButton
              label="Settings"
              place="settings"
              onBack={stay}
              keys={commandKeys(APP_COMMAND.BACK)}
            />
          }
        />
      </CatalogSection>
      <CatalogSection id="toolbar-narrow" title="A narrow bar cuts its title">
        <div className="catalog-narrow">
          <Toolbar title="Quarterly review of the onboarding funnel" actions={<NewAutomation />} />
        </div>
      </CatalogSection>
      <CatalogSection
        id="toolbar-folded"
        title="Told to fold, its controls draw their glyphs alone"
      >
        <Toolbar
          title="Automations"
          folded
          actions={<FoldingButton label="Send feedback" icon={<ComposeIcon />} onClick={stay} />}
        />
      </CatalogSection>
      <CatalogSection id="toolbar-tabs" title="A tab strip's bar wraps its strip in a narrow room">
        <div data-room="narrow">
          <Toolbar
            look={TOOLBAR_LOOK.TABS}
            start={TOOLBAR_INSET.COLUMN}
            title={<Badge>Agent one</Badge>}
            actions={<NewAutomation />}
          />
        </div>
      </CatalogSection>
      <CatalogSection id="toolbar-not-found" title="Not found, under its bar">
        <div className="catalog-empty-room">
          <NotFound
            thing={NOT_FOUND_THING.AUTOMATION}
            bar={{
              lead: (
                <BackButton
                  label="Automations"
                  place="automations"
                  onBack={stay}
                  keys={commandKeys(APP_COMMAND.BACK)}
                />
              ),
            }}
          />
        </div>
      </CatalogSection>
    </>
  );
}

export const TOOLBARS_EXAMPLE: Example = {
  id: "toolbars",
  title: "Toolbars",
  Render: Toolbars,
};
