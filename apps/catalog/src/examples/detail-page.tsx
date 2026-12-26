import {
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  ChoiceBar,
  DETAIL_PAGE_INSET,
  DetailPage,
  GAP,
  MoreButton,
  PAGE_FRAME,
  PencilIcon,
  Stack,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const SECTIONS = [
  {
    id: "goal",
    title: "Goal",
    body: "Move every workspace onto the new runners without a pause in anyone's work.",
  },
  {
    id: "steps",
    title: "Steps",
    body: "Drain one region at a time, watch the queue for a day, then move the next.",
  },
  {
    id: "risks",
    title: "Risks",
    body: "A long-running agent could be cut off mid-turn if its runner drains too early.",
  },
  {
    id: "rollback",
    title: "Rollback",
    body: "Point the region back at the old runners; nothing is deleted until the last one moves.",
  },
  {
    id: "notes",
    title: "Notes",
    body: "Ada owns the drain order. Grace reviews the queue graphs each morning.",
  },
  {
    id: "open",
    title: "Open questions",
    body: "Whether the acme-corporation-engineering-platform workspace needs a window of its own.",
  },
] as const;

const TITLE = "Migrate the workspaces onto the new runners";

function Sections(): React.JSX.Element {
  return (
    <Stack gap={GAP.SECTION}>
      {SECTIONS.map((section) => (
        <Stack key={section.id} gap={GAP.TIGHT}>
          <Text variant={TEXT_VARIANT.SECTION} as={TEXT_ELEMENT.H2}>
            {section.title}
          </Text>
          <Text>{section.body}</Text>
        </Stack>
      ))}
    </Stack>
  );
}

function Task(): React.JSX.Element {
  return (
    <DetailPage
      frame={PAGE_FRAME.PAGE}
      title={TITLE}
      description="A task in the platform workspace."
      actions={
        <>
          <Button variant={BUTTON_VARIANT.OUTLINE} icon={<PencilIcon />}>
            Edit
          </Button>
          <MoreButton thing="Task" />
        </>
      }
    >
      <Sections />
    </DetailPage>
  );
}

function LongTask(): React.JSX.Element {
  return (
    <DetailPage
      frame={PAGE_FRAME.PAGE}
      title={TITLE}
      description="Scroll down: the bar names the task once its title is gone."
    >
      <Stack gap={GAP.SECTION}>
        <Sections />
        <Sections />
      </Stack>
    </DetailPage>
  );
}

function TaskUnderToolbar(): React.JSX.Element {
  return (
    <DetailPage
      frame={PAGE_FRAME.TOOLBAR}
      label={TITLE}
      toolbar={
        <header className="catalog-window-toolbar">
          <Text
            as={TEXT_ELEMENT.H1}
            variant={TEXT_VARIANT.TOOLBAR_TITLE}
            className="catalog-window-toolbar-title"
          >
            {TITLE}
          </Text>
          <Button variant={BUTTON_VARIANT.OUTLINE} icon={<PencilIcon />}>
            Edit
          </Button>
          <MoreButton thing="Task" />
        </header>
      }
    >
      <Sections />
    </DetailPage>
  );
}

const PANEL_TABS = [
  { value: "conversation", label: "Conversation" },
  { value: "checks", label: "Checks" },
] as const;

function TaskInPanel(): React.JSX.Element {
  return (
    <DetailPage
      frame={PAGE_FRAME.TOOLBAR}
      label="Conversation"
      inset={DETAIL_PAGE_INSET.READING}
      toolbar={
        <ChoiceBar
          label="Task"
          items={PANEL_TABS}
          value="conversation"
          onChange={() => undefined}
          look={CHOICE_BAR_LOOK.UNDERLINE}
          panels={(value) => ({ tab: `panel-${value}-tab`, panel: `panel-${value}-panel` })}
        />
      }
    >
      <Sections />
    </DetailPage>
  );
}

function DetailPages(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="detail-page-main" title="Its header over its content">
        <div className="catalog-screen catalog-screen-detail">
          <Task />
        </div>
      </CatalogSection>
      <CatalogSection id="detail-page-phone" title="A phone's width">
        <div className="catalog-screen catalog-screen-phone catalog-screen-detail">
          <Task />
        </div>
      </CatalogSection>
      <CatalogSection
        id="detail-page-pick-up"
        title="Its title in the bar once the header scrolls away"
      >
        <div className="catalog-screen catalog-screen-detail">
          <LongTask />
        </div>
      </CatalogSection>
      <CatalogSection id="detail-page-toolbar" title="Under the window's toolbar">
        <div className="catalog-screen catalog-screen-detail">
          <TaskUnderToolbar />
        </div>
      </CatalogSection>
      <CatalogSection id="detail-page-reading" title="In a side panel, at its tabs' inset">
        <div className="catalog-screen catalog-screen-panel catalog-screen-detail">
          <TaskInPanel />
        </div>
      </CatalogSection>
    </>
  );
}

export const DETAIL_PAGE_EXAMPLE: Example = {
  id: "detail-page",
  title: "Detail page",
  Render: DetailPages,
};
