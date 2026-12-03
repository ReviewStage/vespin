/**
 * pending-manager-row.tsx -- a Manager still on its way, as the sidebar's Managers draw it: its face and name, Starting, with nothing to press or open, until the Manager it becomes lands in its slot (`desktop/pending-managers.ts`).
 */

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
import { ReplayMask } from "@repo/ui/session-replay-marks";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { AgentGlyph } from "../tasks/tab-look.js";

/** A Manager still on its way, in the sidebar: its face and name, Starting, with nothing to press or open. */
export function PendingManagerRow({
  agent,
  place,
  nest,
}: {
  agent: ListedAgent;
  place?: VirtualRowPlace | undefined;
  nest?: ListRowNest | undefined;
}): React.JSX.Element {
  const name = agent.title ?? "";

  return (
    <ListRow
      density={LIST_DENSITY.DENSE}
      ink={LIST_ROW_INK.SIDEBAR}
      leading={<AgentGlyph agent={agent} />}
      title={
        <OneLine words={name}>
          <ReplayMask>{name}</ReplayMask>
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
    />
  );
}
