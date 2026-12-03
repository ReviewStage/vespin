import { TASK_STATUS } from "@repo/features/task-wire";
import {
  AlertIcon,
  BoardIcon,
  CodeIcon,
  DocumentIcon,
  FolderIcon,
  STATUS_TONE,
  type StatusTone,
  TABS_GROUND,
  TABS_MARK,
  Tab,
  TabCard,
  TabCards,
  Tabs,
  TaskStatusMark,
  TEXT_TONE,
  TerminalIcon,
  Text,
  UserIcon,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

interface SampleTab {
  readonly id: string;
  readonly icon: React.JSX.Element;
  readonly label: string;
  readonly detail?: string;
  readonly detailTone?: StatusTone;
  readonly failed?: boolean;
  readonly unread?: boolean;
  readonly anchored?: boolean;
}

const SAMPLE_TABS: readonly SampleTab[] = [
  { id: "description", icon: <DocumentIcon />, label: "Description" },
  {
    id: "inbox",
    icon: <FolderIcon />,
    label: "Inbox",
    detail: "3",
    detailTone: STATUS_TONE.ATTENTION,
  },
  { id: "agent", icon: <UserIcon />, label: "Refresh tokens before they expire" },
  { id: "failed", icon: <UserIcon />, label: "Migrate the sessions table", failed: true },
  { id: "changes", icon: <CodeIcon />, label: "Changes", unread: true },
  { id: "terminal", icon: <TerminalIcon />, label: "Terminal" },
  { id: "board", icon: <BoardIcon />, label: "token-refresh.ts" },
];

const FRAME_TABS: readonly SampleTab[] = [
  {
    id: "task",
    icon: <TaskStatusMark status={TASK_STATUS.IN_PROGRESS} />,
    label: "Refresh tokens before they expire",
    anchored: true,
  },
  ...SAMPLE_TABS.filter((tab) => tab.id !== "description"),
];

function movedTabs(tabs: readonly SampleTab[], from: number, to: number): SampleTab[] {
  const lead = tabs.filter((tab) => tab.anchored === true).length;
  from += lead;
  to += lead;
  const moved = [...tabs];
  const [taken] = moved.splice(from, 1);

  if (taken !== undefined) moved.splice(to, 0, taken);

  return moved;
}

function Strip({
  narrow = false,
  frame = false,
  underline = false,
}: {
  narrow?: boolean;
  frame?: boolean;
  underline?: boolean;
}): React.JSX.Element {
  const [tabs, setTabs] = useState<readonly SampleTab[]>(frame ? FRAME_TABS : SAMPLE_TABS);
  const [chosen, setChosen] = useState("agent");
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());

  return (
    <div
      className={narrow ? "catalog-tab-row catalog-tab-row-narrow" : "catalog-tab-row"}
      data-frame={frame}
    >
      <Tabs
        label={narrow ? "Narrow tabs" : frame ? "Tabs on the frame" : "Tabs"}
        ground={frame ? TABS_GROUND.FRAME : TABS_GROUND.GROUND}
        mark={underline ? TABS_MARK.UNDERLINE : TABS_MARK.PILL}
        onMove={(from, to) => setTabs((was) => movedTabs(was, from, to))}
      >
        {tabs.map((tab) => (
          <Tab
            key={tab.id}
            icon={tab.icon}
            label={tab.label}
            detail={tab.detail}
            detailTone={tab.detailTone}
            endMark={
              tab.failed === true ? (
                <span className="catalog-end-mark" role="img" aria-label="Failed">
                  <AlertIcon />
                </span>
              ) : undefined
            }
            unread={tab.unread === true && !seen.has(tab.id)}
            anchored={tab.anchored === true}
            selected={tab.id === chosen}
            onSelect={() => {
              setChosen(tab.id);
              setSeen((was) => new Set([...was, tab.id]));
            }}
            onClose={
              tab.anchored === true
                ? undefined
                : () => {
                    const rest = tabs.filter((each) => each.id !== tab.id);
                    setTabs(rest);

                    if (tab.id === chosen) setChosen(rest[0]?.id ?? "");
                  }
            }
          />
        ))}
      </Tabs>
    </div>
  );
}

function Cards(): React.JSX.Element {
  const [chosen, setChosen] = useState(1);
  const [picked, setPicked] = useState<string | undefined>(undefined);

  const cards = [
    {
      icon: <DocumentIcon />,
      label: "Fix token refresh",
      detail: "Description · Code",
    },
    { icon: <FolderIcon />, label: "Inbox", detail: undefined },
    {
      icon: <DocumentIcon />,
      label: "Migrate the sessions table",
      detail: "Changes",
      detailIcon: <UserIcon />,
    },
  ];

  return (
    <>
      <TabCards label="Recent tabs">
        {cards.map((card, at) => (
          <TabCard
            key={card.label}
            icon={card.icon}
            label={card.label}
            detail={card.detail}
            detailIcon={card.detailIcon}
            here={at === 0}
            chosen={at === chosen}
            onPoint={() => setChosen(at)}
            onPick={() => setPicked(card.label)}
          />
        ))}
      </TabCards>
      <Text tone={TEXT_TONE.MUTED}>
        {picked === undefined ? "Press a card to pick it." : `Picked ${picked}.`}
      </Text>
    </>
  );
}

function TabsExamples(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="tabs-strip" title="A strip: choose, close, drag">
        <Strip />
      </CatalogSection>
      <CatalogSection
        id="tabs-frame"
        title="On the frame: the chosen tab lifted in the sheet's ground"
      >
        <Strip frame />
      </CatalogSection>
      <CatalogSection
        id="tabs-underline"
        title="Underlined: no tab lifted, the chosen one marked by a bar on the row's foot"
      >
        <Strip underline />
      </CatalogSection>
      <CatalogSection id="tabs-narrow" title="Narrow: the strip scrolls, the chosen tab pinned">
        <Strip narrow />
      </CatalogSection>
      <CatalogSection id="tabs-cards" title="A switcher's recent cards">
        <Cards />
      </CatalogSection>
    </>
  );
}

export const TABS_EXAMPLE: Example = {
  id: "tabs",
  title: "Tabs",
  Render: TabsExamples,
};
