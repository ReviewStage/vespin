import {
  GlyphSlot,
  LIST_DENSITY,
  LIST_INSET,
  List,
  ListRow,
  MachineCard,
  MachineCardGrid,
  MachineCardGridSkeleton,
  PROGRESS_TONE,
  SkeletonRegion,
  STATUS_TONE,
  StatusGlyph,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { GLYPH, ICON_SIZE } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const ONLINE = { tone: STATUS_TONE.COMPLETE, label: "Online" } as const;

const OFFLINE = { tone: STATUS_TONE.NEUTRAL, label: "Offline" } as const;

const AGENTS = ["Fix the login redirect", "Write the release notes", "Bump the host to 0.21"];

function AgentRows({
  names,
  onOpen,
}: {
  names: readonly string[];
  onOpen: (name: string) => void;
}): React.JSX.Element {
  return (
    <List label="Running agents" inset={LIST_INSET.ROW} density={LIST_DENSITY.COMPACT}>
      {names.map((name) => (
        <ListRow
          key={name}
          leading={
            <GlyphSlot size={ICON_SIZE.MEDIUM}>
              <GLYPH.AGENT />
            </GlyphSlot>
          }
          title={name}
          onPress={() => onOpen(name)}
        />
      ))}
    </List>
  );
}

function LoadingMachinesSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label="Loading machines">
      <MachineCardGridSkeleton count={2} />
    </SkeletonRegion>
  );
}

function MachineCardsExample(): React.JSX.Element {
  const [opened, setOpened] = useState("Nothing yet");

  return (
    <CatalogSection id="machine-cards" title="Machine cards">
      <MachineCardGrid label="Machines">
        <MachineCard
          mark={
            <StatusGlyph {...ONLINE}>
              <GlyphSlot size={ICON_SIZE.MEDIUM}>
                <GLYPH.DESKTOP />
              </GlyphSlot>
            </StatusGlyph>
          }
          name="Ada's MacBook Pro"
          detail="This Mac · macOS"
          usage={[
            { label: "CPU", usedPercent: 34 },
            { label: "Memory", usedPercent: 88, tone: PROGRESS_TONE.ATTENTION },
          ]}
          section={{ title: "Running", count: "3 agents" }}
        >
          <AgentRows names={AGENTS} onOpen={setOpened} />
        </MachineCard>
        <MachineCard
          mark={
            <StatusGlyph {...ONLINE}>
              <GlyphSlot size={ICON_SIZE.MEDIUM}>
                <GLYPH.HOST />
              </GlyphSlot>
            </StatusGlyph>
          }
          name="build-box"
          detail="Grace Hopper's · Linux"
          section={{ title: "Running", count: "1 agent" }}
        >
          <AgentRows names={AGENTS.slice(0, 1)} onOpen={setOpened} />
        </MachineCard>
        <MachineCard
          mark={
            <StatusGlyph {...OFFLINE}>
              <GlyphSlot size={ICON_SIZE.MEDIUM}>
                <GLYPH.DESKTOP />
              </GlyphSlot>
            </StatusGlyph>
          }
          name="Alan's Mac mini, whose name runs longer than the card is wide"
          detail="Alan Turing's · macOS"
          section={{ title: "Running", count: "None" }}
        >
          {null}
        </MachineCard>
      </MachineCardGrid>
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {`Opened: ${opened}`}
      </Text>
      <LoadingMachinesSkeleton />
    </CatalogSection>
  );
}

export const MACHINE_CARDS_EXAMPLE: Example = {
  id: "machine-cards",
  title: "Machine cards",
  Render: MachineCardsExample,
};
