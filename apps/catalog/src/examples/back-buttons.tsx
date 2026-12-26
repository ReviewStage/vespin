import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import {
  BACK_BUTTON_LOOK,
  BackButton,
  BackLink,
  BUTTON_VARIANT,
  Button,
  IconButton,
  NAV_CURRENT,
  NavItem,
  PaneBar,
  Toolbar,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function stay(): void {}

function BackButtons(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="back-button-header" title="In a bar">
        <Toolbar
          lead={
            <BackButton
              label="Inbox"
              place="inbox"
              onBack={stay}
              keys={commandKeys(APP_COMMAND.BACK)}
            />
          }
          title="Nightly triage"
        />
      </CatalogSection>
      <CatalogSection id="back-button-folded" title="In a bar that folds its words">
        <div className="catalog-folded">
          <Toolbar
            lead={
              <BackButton
                label="Inbox"
                place="Inbox"
                onBack={stay}
                keys={commandKeys(APP_COMMAND.BACK)}
              />
            }
            title="New thread"
            actions={
              <Button variant={BUTTON_VARIANT.QUIET} onClick={stay}>
                Discard
              </Button>
            }
          />
        </div>
      </CatalogSection>
      <CatalogSection id="back-button-glyph" title="Its glyph alone at a bar's start">
        <PaneBar
          start={
            <BackButton
              look={BACK_BUTTON_LOOK.GLYPH}
              label="Messages"
              place="messages"
              onBack={stay}
              keys={commandKeys(APP_COMMAND.BACK)}
            />
          }
          title="Thread"
          end={<IconButton icon={<GLYPH.CLOSE />} label="Close thread" onClick={stay} />}
        />
      </CatalogSection>
      <CatalogSection id="back-button-column" title="At the top of a column">
        <div className="catalog-narrow">
          <BackButton
            look={BACK_BUTTON_LOOK.COLUMN}
            label="All versions"
            place="all versions"
            onBack={stay}
            keys={commandKeys(APP_COMMAND.BACK)}
          />
          <NavItem current={NAV_CURRENT.PAGE}>Today, 9:41 AM</NavItem>
          <NavItem>Yesterday, 4:12 PM</NavItem>
        </div>
      </CatalogSection>
      <CatalogSection
        id="back-link"
        title="A link back to a page, folding to its glyph when narrow"
      >
        <BackLink label="Back" href="#back-link" />
      </CatalogSection>
      <CatalogSection id="back-button-trail" title="A page with a parent leads with its trail">
        <Toolbar
          trail={[{ label: "Automations", icon: <GLYPH.AUTOMATION />, onPress: stay }]}
          title="Nightly triage"
        />
      </CatalogSection>
    </>
  );
}

export const BACK_BUTTONS_EXAMPLE: Example = {
  id: "back-buttons",
  title: "Back buttons",
  Render: BackButtons,
};
