import { ROW_SEARCH } from "@repo/features/search-score";
import {
  AVATAR_SIZE,
  Avatar,
  Badge,
  CHIP_POPOVER_LOOK,
  ChipPopover,
  type ChipPopoverFact,
  ChipPopoverMenuPanel,
  MENU_ROW_WHY,
  type MenuRow,
  STATUS_TONE,
  StatusGlyph,
  type StatusTone,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const STATES = [
  { id: "off", words: "Off", tone: STATUS_TONE.NEUTRAL },
  { id: "booting", words: "Booting", tone: STATUS_TONE.STARTING },
  { id: "running", words: "Running", tone: STATUS_TONE.COMPLETE },
] as const satisfies readonly { id: string; words: string; tone: StatusTone }[];

function sandboxFacts(words: string, tone: StatusTone): readonly ChipPopoverFact[] {
  return [
    {
      label: "Status",
      icon: <GLYPH.SANDBOX_STATE aria-hidden="true" />,
      value: (
        <Badge tone={tone} live={tone !== STATUS_TONE.NEUTRAL}>
          {words}
        </Badge>
      ),
    },
    { label: "CPU", icon: <GLYPH.CPU aria-hidden="true" />, value: "4 vCPUs" },
    { label: "Memory", icon: <GLYPH.RAM aria-hidden="true" />, value: "8 GB" },
  ];
}

function cloudGlyph(words: string, tone: StatusTone): React.JSX.Element {
  return (
    <StatusGlyph tone={tone} label={words} hinted={false}>
      <GLYPH.CLOUD aria-hidden="true" />
    </StatusGlyph>
  );
}

const PLACES: readonly MenuRow[] = [
  { id: "cloud", label: "Cloud", icon: cloudGlyph("Running", STATUS_TONE.COMPLETE) },
  { id: "studio", label: "MacBook Pro", icon: <GLYPH.DESKTOP aria-hidden="true" /> },
  {
    id: "mini",
    label: "Mac mini",
    icon: <GLYPH.DESKTOP aria-hidden="true" />,
    detail: "Offline",
  },
];

function WithMoveTo(): React.JSX.Element {
  return (
    <ChipPopover
      label="Machine"
      glyph={cloudGlyph("Running", STATUS_TONE.COMPLETE)}
      words="Cloud"
      said="Running"
      title="Cloud sandbox"
      facts={sandboxFacts("Running", STATUS_TONE.COMPLETE)}
      menu={{
        heading: "Move to",
        rows: PLACES,
        value: "cloud",
        search: ROW_SEARCH,
        noMatch: "No places",
        onPick: () => undefined,
      }}
    />
  );
}

function face(id: string, name: string): React.JSX.Element {
  return <Avatar id={id} name={name} size={AVATAR_SIZE.INLINE} decorative />;
}

const MEMBERS = [
  { id: "ada", name: "You", assignee: true, machines: true },
  { id: "manuel", name: "Manuel Ruiz", assignee: false, machines: true },
  { id: "charles", name: "Charles Lin", assignee: false, machines: false },
  { id: "priya", name: "Priya Shah", assignee: false, machines: false },
  { id: "tomas", name: "Tomás Silva", assignee: false, machines: false },
] as const;

function memberRow(member: (typeof MEMBERS)[number]): MenuRow {
  return {
    id: member.id,
    label: member.name,
    icon: face(member.id, member.name),
    end: (
      <>
        {member.assignee ? (
          <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            Assignee
          </Text>
        ) : null}
        {member.machines ? <GLYPH.DESKTOP aria-label="Agents may use their machines" /> : null}
      </>
    ),
    ...(member.assignee ? { disabled: "You're the assignee", why: MENU_ROW_WHY.MARK } : undefined),
  };
}

function Followers(): React.JSX.Element {
  const [machines, setMachines] = useState(true);

  const [following, setFollowing] = useState<ReadonlySet<string>>(
    new Set(["ada", "manuel", "charles"]),
  );

  const [listed, setListed] = useState<ReadonlySet<string>>(following);

  const toggle = (id: string) => {
    setListed((now) => new Set([...now, id]));
    setFollowing((now) => {
      const next = new Set(now);

      if (!next.delete(id)) next.add(id);

      return next;
    });
  };

  return (
    <ChipPopover
      label="Followers"
      glyph={<GLYPH.SHOW aria-hidden="true" />}
      words="Following"
      menu={{
        rows: MEMBERS.map((member) => ({
          ...memberRow(member),
          searchOnly: !listed.has(member.id),
        })),
        checked: following,
        placeholder: "Add or remove followers",
        search: ROW_SEARCH,
        noMatch: "No one matches",
        onPick: toggle,
        foot: [
          {
            id: "machines",
            label: "Let agents here use my machines",
            icon: <GLYPH.DESKTOP aria-hidden="true" />,
            toggle: { on: machines, onToggle: () => setMachines(!machines) },
          },
        ],
      }}
    />
  );
}

const SENDERS: readonly MenuRow[] = [
  { id: "anyone", label: "Anyone" },
  { id: "agents", label: "Any agent", icon: <GLYPH.AGENT aria-hidden="true" /> },
  ...MEMBERS.map((member) => ({
    id: member.id,
    label: member.name,
    icon: face(member.id, member.name),
  })),
];

function FilterChip(): React.JSX.Element {
  const [from, setFrom] = useState("anyone");
  const picked = SENDERS.find((row) => row.id === from);

  return (
    <ChipPopover
      label="From"
      look={CHIP_POPOVER_LOOK.FILTER}
      lit={from !== "anyone"}
      glyph={<GLYPH.PERSON aria-hidden="true" />}
      words={from === "anyone" || picked === undefined ? "From" : `From: ${picked.label}`}
      menu={{
        rows: SENDERS,
        value: from,
        placeholder: "From",
        search: ROW_SEARCH,
        noMatch: "No one matches",
        onPick: setFrom,
      }}
    />
  );
}

function InMenu(): React.JSX.Element {
  const [place, setPlace] = useState("cloud");

  return (
    <ChipPopoverMenuPanel
      title="Machine"
      facts={sandboxFacts("Running", STATUS_TONE.COMPLETE)}
      menu={{
        rows: PLACES,
        value: place,
        search: ROW_SEARCH,
        noMatch: "No places",
        onPick: setPlace,
      }}
      onBack={() => undefined}
      onClose={() => undefined}
    />
  );
}

function ChipPopovers(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="chip-popover-states" title="A cloud sandbox in each state">
        <div className="catalog-glyph-line catalog-chip-popover-stage">
          {STATES.map((state) => (
            <ChipPopover
              key={state.id}
              label="Machine"
              glyph={cloudGlyph(state.words, state.tone)}
              words="Cloud"
              said={state.words}
              title="Cloud sandbox"
              facts={sandboxFacts(state.words, state.tone)}
            />
          ))}
        </div>
      </CatalogSection>
      <CatalogSection id="chip-popover-menu" title="With a menu section under the facts">
        <div className="catalog-glyph-line catalog-chip-popover-stage">
          <WithMoveTo />
        </div>
      </CatalogSection>
      <CatalogSection
        id="chip-popover-rows"
        title="A checklist found by a search, with a pinned row"
      >
        <div className="catalog-glyph-line catalog-chip-popover-stage">
          <Followers />
        </div>
      </CatalogSection>
      <CatalogSection id="chip-popover-filter" title="A filter, lit once it holds a value">
        <div className="catalog-glyph-line catalog-chip-popover-stage">
          <FilterChip />
        </div>
      </CatalogSection>
      <CatalogSection
        id="chip-popover-menu-panel"
        title="Its facts and menu as another menu's panel"
      >
        <InMenu />
      </CatalogSection>
    </>
  );
}

export const CHIP_POPOVERS_EXAMPLE: Example = {
  id: "chip-popovers",
  title: "Chip popovers",
  Render: ChipPopovers,
};
