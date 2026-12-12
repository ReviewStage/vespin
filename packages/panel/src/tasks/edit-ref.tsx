import type { AgentSummary, ListedAgent } from "@repo/features/agent-wire";
import {
  type ConflictWords,
  namedConflict,
  OWN_CONFLICT,
  UNNAMED_CONFLICT,
} from "@repo/features/description-edit-words";
import { agentGlyphState, GLYPH_STATE, type GlyphState } from "@repo/features/glyph-state";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  DESCRIPTION_ACTOR,
  type DescriptionLastEdit,
  type DescriptionSectionEdit,
} from "@repo/features/task-wire";
import { agoText } from "@repo/features/time-format";
import { useMinute } from "@repo/ui";
import {
  ACTOR_KIND,
  ACTOR_STATE,
  type Actor,
  type ActorState,
  activityWords,
  actorName,
  distinctActors,
  type EditAgent,
  type EditReader,
  editActor,
  latestActivity,
} from "@repo/ui/actor-model";
import { useMemo, useRef } from "react";
import { ActorRef, PersonCard } from "../actor-ref.js";
import { useMemberDirectory } from "../member-directory.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { agentName, providerOf } from "./agent-model.js";
import { AgentCard, agentSubject, NOTHING_HELD } from "./agent-ref.js";
import { agentsNow, type HeldAgents } from "./use-agents.js";
import { useOpenPlace } from "./use-open-link.js";

const ACTOR_OF_GLYPH = {
  [GLYPH_STATE.WORKING]: ACTOR_STATE.WORKING,
  [GLYPH_STATE.FAILED]: ACTOR_STATE.FAILED,
  [GLYPH_STATE.REST]: ACTOR_STATE.REST,
} as const satisfies Record<GlyphState, ActorState>;

type AgentOpen = ((agentId: string) => void) | undefined;

export interface EditAgents {
  readonly listedNow: () => ReturnType<typeof agentsNow>;
  readonly agentNow: (agentId: string) => AgentSummary | undefined;
  readonly models: HeldAgents["models"];
  readonly followsRows: boolean;
  readonly onOpen: AgentOpen;
}

export type TaskReader = Pick<EditReader, "readerId">;

function agentIn(control: HeldAgents, agentId: string): AgentSummary | undefined {
  if ("rows" in control) return control.rowNow(agentId);

  return (
    control.agents?.find((each) => each.id === agentId) ??
    control.archived?.find((each) => each.id === agentId)
  );
}

interface OwnControl {
  readonly subject: string | undefined;
  control: HeldAgents;
}

function subjectOf(control: HeldAgents): string | undefined {
  return "rows" in control ? control.rows.taskId : undefined;
}

export function editAgentsOf(control: HeldAgents, onOpen: AgentOpen): EditAgents {
  return {
    listedNow: () => agentsNow(control),
    agentNow: (agentId) => agentIn(control, agentId),
    models: control.models,
    followsRows: "rows" in control,
    onOpen,
  };
}

export function useEditAgents(
  control: HeldAgents | undefined,
  onOpen: AgentOpen,
): EditAgents | undefined {
  const own = useRef<OwnControl | undefined>(undefined);
  const subject = control === undefined ? undefined : subjectOf(control);

  const held = own.current;

  if (control !== undefined && held !== undefined && held.subject === subject) {
    held.control = control;
  } else if (control !== undefined) {
    own.current = { subject, control };
  }

  const kept = control === undefined ? undefined : own.current;
  const models = control?.models;
  const followsRows = control !== undefined && "rows" in control;

  const unfollowed =
    control === undefined || !followsRows
      ? control
      : control.rows.followed
        ? undefined
        : control.rows.held;

  return useMemo(() => {
    if (kept === undefined) return undefined;

    return {
      listedNow: () => agentsNow(kept.control),
      agentNow: (agentId) => agentIn(kept.control, agentId),
      models,
      followsRows,
      onOpen,
    };
  }, [kept, models, followsRows, unfollowed, onOpen]);
}

export interface EditPlace {
  readonly reader: EditReader;
  readonly sections: readonly DescriptionSectionEdit[];
  readonly agents: EditAgents | undefined;
  readonly workspaceAgentNow?: ((agentId: string) => ListedAgent | undefined) | undefined;
}

function agentOf(
  edit: DescriptionLastEdit,
  place: Pick<EditPlace, "agents" | "workspaceAgentNow">,
): AgentSummary | undefined {
  const { agentId } = edit;

  if (agentId === undefined) return undefined;

  return place.agents?.agentNow(agentId) ?? place.workspaceAgentNow?.(agentId);
}

function writerOf(
  edit: DescriptionLastEdit,
  place: EditPlace,
  resolved?: AgentSummary | undefined,
): Actor | undefined {
  const agent = resolved ?? agentOf(edit, place);

  const found: EditAgent | undefined =
    agent === undefined
      ? undefined
      : {
          provider: providerOf(agent.model),
          state: ACTOR_OF_GLYPH[agentGlyphState(agent.status)],
          ...(agent.face === undefined ? undefined : { face: agent.face }),
        };

  return editActor(edit, place.reader, found);
}

export function conflictWords(
  edit: DescriptionLastEdit | undefined,
  place: EditPlace,
): ConflictWords {
  const writer = edit === undefined ? undefined : writerOf(edit, place);

  if (writer === undefined || edit === undefined) return UNNAMED_CONFLICT;

  if (writer.kind === ACTOR_KIND.PERSON && writer.you) return OWN_CONFLICT;
  const agent = agentOf(edit, place);

  const named =
    agent === undefined || writer.kind !== ACTOR_KIND.AGENT
      ? writer
      : { ...writer, name: agentName(agent, place.agents?.models) };

  return namedConflict(actorName(named));
}

function latestLine(actor: Actor, place: EditPlace, now: number): string | undefined {
  const activity = latestActivity(place.sections, actor);

  if (activity === undefined) return undefined;

  return `${activityWords(activity)} · ${agoText(activity.at, now)}`;
}

function PersonRef({
  actor,
  place,
  sentence = false,
  faceOnly = false,
}: {
  actor: Actor;
  place: EditPlace;
  sentence?: boolean;
  faceOnly?: boolean;
}): React.JSX.Element {
  const now = useMinute();

  const card =
    actor.kind === ACTOR_KIND.PERSON ? (
      <PersonCard actor={actor} latest={latestLine(actor, place, now)} />
    ) : undefined;

  return <ActorRef actor={actor} card={card} sentence={sentence} faceOnly={faceOnly} />;
}

function WriterRef({
  edit,
  place,
  sentence,
  faceOnly,
}: {
  edit: DescriptionLastEdit;
  place: EditPlace;
  sentence: boolean;
  faceOnly: boolean;
}): React.JSX.Element | null {
  const listed = useTaskListRow(useTaskListCollections().agents, edit.agentId);
  const openPlace = useOpenPlace();
  const local = edit.agentId === undefined ? undefined : place.agents?.agentNow(edit.agentId);
  const agent = local ?? listed;
  const actor = writerOf(edit, place, agent);

  if (actor === undefined) return null;

  if (actor.kind !== ACTOR_KIND.AGENT) {
    return <PersonRef actor={actor} place={place} sentence={sentence} faceOnly={faceOnly} />;
  }

  if (agent === undefined) {
    return <ActorRef actor={actor} faceOnly={faceOnly} />;
  }

  if (local !== undefined && place.agents !== undefined) {
    const { onOpen, models } = place.agents;
    const subject = agentSubject(place.agents.listedNow(), local.id, NOTHING_HELD, false);

    return (
      <ActorRef
        actor={{ ...actor, name: subject.name }}
        card={<AgentCard subject={subject} models={models} />}
        onOpen={onOpen === undefined ? undefined : () => onOpen(local.id)}
        faceOnly={faceOnly}
      />
    );
  }

  const namedActor = { ...actor, name: agentName(agent, place.agents?.models) };

  const open =
    openPlace === undefined
      ? undefined
      : () =>
          openPlace({
            kind: LINK_DESTINATION.AGENT,
            ...(agent.taskId === null ? undefined : { taskId: agent.taskId }),
            agentId: agent.id,
          });

  return <ActorRef actor={namedActor} onOpen={open} faceOnly={faceOnly} />;
}

export function useEditReader(reader: TaskReader): EditReader {
  const { members, former } = useMemberDirectory();
  const { readerId } = reader;

  return useMemo(() => ({ readerId, members, former }), [readerId, members, former]);
}

export function editorEditsOf(
  edits: readonly DescriptionLastEdit[],
  place: EditPlace,
): readonly DescriptionLastEdit[] {
  const pairs = edits.flatMap((edit) => {
    const actor = writerOf(edit, place);

    return actor === undefined ? [] : [{ edit, actor }];
  });

  const kept = new Set(distinctActors(pairs.map((pair) => pair.actor)));

  return pairs.flatMap(({ edit, actor }) => (kept.has(actor) ? [edit] : []));
}

export function EditedBy({
  edit,
  place,
  sentence = false,
  faceOnly = false,
}: {
  edit: DescriptionLastEdit;
  place: EditPlace;
  sentence?: boolean;
  faceOnly?: boolean;
}): React.JSX.Element | null {
  if (edit.actor === DESCRIPTION_ACTOR.EARLIER) return null;

  return <WriterRef edit={edit} place={place} sentence={sentence} faceOnly={faceOnly} />;
}
