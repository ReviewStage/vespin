import { BOOT_WORDS } from "@repo/features/agent-boot-words";
import type { ListedAgent } from "@repo/features/agent-wire";
import {
  LIST_DENSITY,
  LIST_ROW_INK,
  ListRow,
  type ListRowNest,
  OneLine,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { useManagerNameOf } from "../tasks/manager-name.js";
import { AgentGlyph } from "../tasks/tab-look.js";

export function PendingManagerRow({
  agent,
  place,
  nest,
  depth,
}: {
  agent: ListedAgent;
  depth?: number | undefined;
  place?: VirtualRowPlace | undefined;
  nest?: ListRowNest | undefined;
}): React.JSX.Element {
  const nameOf = useManagerNameOf();
  const name = nameOf(agent);

  return (
    <ListRow
      density={LIST_DENSITY.DENSE}
      ink={LIST_ROW_INK.SIDEBAR}
      leading={<AgentGlyph agent={agent} showsManagerWork />}
      title={
        <OneLine words={name}>
          <ReplayPrivate>{name}</ReplayPrivate>
        </OneLine>
      }
      meta={
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {BOOT_WORDS.STARTING}
        </Text>
      }
      muted
      place={place}
      nest={nest}
      depth={depth}
      lineage
    />
  );
}
