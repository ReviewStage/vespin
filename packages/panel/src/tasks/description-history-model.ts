import type { AgentSummary } from "@repo/features/agent-wire";
import {
  DESCRIPTION_ACTOR,
  type DescriptionEditor,
  type DescriptionRevisionLine,
} from "@repo/features/task-wire";
import type { FormerMember, WorkspaceMember } from "@repo/features/workspace-wire";
import {
  ACTOR_KIND,
  ACTOR_STATE,
  type Actor,
  actorName,
  type PersonActor,
  personActor,
  SOMEONE_REASON,
} from "@repo/ui/actor-model";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { providerOf } from "./agent-model.js";

export interface HistoryReader {
  readonly id: string | undefined;
  readonly name: string | undefined;
  readonly pictureUrl: string | undefined;
  readonly members?: readonly WorkspaceMember[];
  readonly former?: readonly FormerMember[];
}

function personOf(by: DescriptionEditor | undefined, reader: HistoryReader): Actor {
  const yours = by !== undefined && reader.id !== undefined && by.userId === reader.id;

  if (!yours) return personActor(by, reader.members, undefined, reader.former);

  const you: PersonActor = {
    kind: ACTOR_KIND.PERSON,
    userId: reader.id,
    name: reader.name ?? "",
    you: true,
  };

  return reader.pictureUrl === undefined ? you : { ...you, pictureUrl: reader.pictureUrl };
}

export function revisionAuthorOf(
  line: Pick<DescriptionRevisionLine, "lastEdit" | "agentId">,
  reader: HistoryReader,
  agents: readonly Pick<AgentSummary, "id" | "model">[],
): Actor {
  const { lastEdit } = line;

  switch (lastEdit.actor) {
    case DESCRIPTION_ACTOR.DEVELOPER:
      return personOf(lastEdit.by, reader);
    case DESCRIPTION_ACTOR.AGENT: {
      const agent = agents.find((each) => each.id === line.agentId);

      return {
        kind: ACTOR_KIND.AGENT,
        name: lastEdit.label ?? TAB_WORDS.AGENT,
        provider: agent === undefined ? undefined : providerOf(agent.model),
        state: ACTOR_STATE.REST,
      };
    }

    case DESCRIPTION_ACTOR.EARLIER:
      return { kind: ACTOR_KIND.SOMEONE, reason: SOMEONE_REASON.EARLIER };
  }
}

export function revisionOfSave(
  revisions: readonly DescriptionRevisionLine[],
  at: number,
  complete: boolean,
): number | undefined {
  const before = revisions.findIndex((line) => line.lastEdit.at < at);

  if (before === -1) return complete ? revisions.at(-1)?.seq : undefined;

  return (revisions[before - 1] ?? revisions[before])?.seq;
}

export function opensSections(line: DescriptionRevisionLine): boolean {
  return (
    line.changes > 1 &&
    line.restoredFrom === undefined &&
    line.lastEdit.actor !== DESCRIPTION_ACTOR.EARLIER
  );
}

export function sectionName(heading: string): string {
  return heading === "" ? "Opening" : heading;
}

export const REVISION_SOURCE = {
  AGENT: "agent",
} as const;

export type RevisionSource = {
  readonly kind: typeof REVISION_SOURCE.AGENT;
  readonly agentId: string;
};

export function revisionSource(
  line: Pick<DescriptionRevisionLine, "lastEdit" | "agentId">,
): RevisionSource | undefined {
  const { lastEdit } = line;

  if (lastEdit.actor === DESCRIPTION_ACTOR.AGENT && line.agentId !== undefined) {
    return { kind: REVISION_SOURCE.AGENT, agentId: line.agentId };
  }

  return undefined;
}

export function sourceLabel(_source: RevisionSource, author: Actor): string {
  return `Open ${actorName(author)}`;
}
