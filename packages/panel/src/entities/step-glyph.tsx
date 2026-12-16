import { ENTITY_KIND } from "@repo/features/entity-kind";
import { GLYPH } from "@repo/ui/icons";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { usePerson } from "../member-directory.js";
import { ROUTED_PLACE, type RoutedPlace } from "../places/routed-places.js";
import type { Place, StepRouting, StepTitle } from "../places/window-steps.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { PlanGlyph, TAB_KIND, tabLook } from "../tasks/tab-look.js";
import { EntityGlyph } from "./entity-glyph.js";

const PLACE_GLYPHS: ReadonlyMap<RoutedPlace, React.JSX.Element> = new Map<
  RoutedPlace,
  React.JSX.Element
>([
  [ROUTED_PLACE.HOME, <EntityGlyph key="home" kind={ENTITY_KIND.HOME} />],
  [ROUTED_PLACE.INBOX, <EntityGlyph key="inbox" kind={ENTITY_KIND.INBOX} />],
  [ROUTED_PLACE.BOARD, <EntityGlyph key="board" kind={ENTITY_KIND.BOARD} />],
  [ROUTED_PLACE.DRAFTS, <GLYPH.DRAFTS_AND_SENT key="drafts" />],
  [ROUTED_PLACE.SEARCH, <GLYPH.SEARCH key="search" />],
  [ROUTED_PLACE.AUTOMATIONS, <EntityGlyph key="automations" kind={ENTITY_KIND.AUTOMATIONS} />],
  [ROUTED_PLACE.SETTINGS, <EntityGlyph key="settings" kind={ENTITY_KIND.SETTINGS} />],
  [ROUTED_PLACE.ADMIN, <EntityGlyph key="admin" kind={ENTITY_KIND.ADMIN} />],
  [ROUTED_PLACE.VERSION_HISTORY, <GLYPH.HISTORY key="version-history" />],
]);

const PERSON_WORDS = "Profile";

function TaskStepGlyph({ taskId }: { taskId: string }): React.JSX.Element {
  const task = useTaskListRow(useTaskListCollections().tasks, taskId);

  return <PlanGlyph status={task?.status} />;
}

function AgentStepGlyph({ agentId }: { agentId: string }): React.JSX.Element {
  const agent = useTaskListRow(useTaskListCollections().agents, agentId);

  return tabLook({ kind: TAB_KIND.AGENT, name: undefined, agent }).icon;
}

function PersonStepGlyph({ userId, name }: { userId: string; name: string }): React.JSX.Element {
  return <ActorMark actor={usePerson({ userId, name })} size={ACTOR_SIZE.INLINE} />;
}

export interface GlyphStep extends StepRouting {
  readonly place: Place;
  readonly title: StepTitle | undefined;
}

export function StepGlyph({ step }: { step: GlyphStep }): React.JSX.Element {
  const { place, routed, params, title } = step;

  if (place.task !== undefined) return <TaskStepGlyph taskId={place.task.taskId} />;

  if (routed === ROUTED_PLACE.AGENT && params.agentId !== undefined) {
    return <AgentStepGlyph agentId={params.agentId} />;
  }

  if (routed === ROUTED_PLACE.PERSON && params.userId !== undefined) {
    return <PersonStepGlyph userId={params.userId} name={title?.label ?? PERSON_WORDS} />;
  }

  return (
    (routed === undefined ? undefined : PLACE_GLYPHS.get(routed)) ?? (
      <EntityGlyph kind={ENTITY_KIND.HOME} />
    )
  );
}
