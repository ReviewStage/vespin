import { ENTITY_KIND } from "@repo/features/entity-kind";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import type { PageLine, PagePlace, PageShower } from "@repo/features/page-wire";
import { HoverCard, HoverCardHead, HoverCardSkeleton, PageThumb, useMinute } from "@repo/ui";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { useRef } from "react";
import { ACTOR_KIND, ACTOR_STATE, type Actor } from "../actor-model.js";
import { PROVENANCE_VERB, ProvenanceRow } from "../actor-ref.js";
import { appPlatform } from "../app-platform.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import {
  useAgentPending,
  useTaskListCollections,
  useTaskListRow,
} from "../task-list-collections.js";
import { Time } from "../time.js";
import { agentActor } from "./agent-model.js";
import { PAGE_SANDBOX } from "./page-sandbox.js";
import { PAGE_ROOM, usePageTheme } from "./page-theme.js";
import { useKnownNames } from "./use-known-names.js";
import { useOpenPlace } from "./use-open-link.js";

interface CardPage {
  readonly place: PagePlace;
  readonly page: PageLine;
}

function PagePreview({ place, page }: CardPage): React.JSX.Element {
  const frame = useRef<HTMLIFrameElement>(null);
  usePageTheme(frame, PAGE_ROOM.OWN);

  return (
    <PageThumb
      frameRef={frame}
      frame={{
        title: `${page.title} preview`,
        src: appPlatform().pageFrameUrl({ ...place, pageId: page.id, version: page.version }),
        sandbox: PAGE_SANDBOX,
      }}
    />
  );
}

function useShowerActor(shownBy: PageShower | undefined, place: PagePlace): Actor | undefined {
  const known = useKnownNames();
  const listed = useTaskListRow(useTaskListCollections().agents, shownBy?.agentId);
  useAgentPending(shownBy?.agentId);

  if (shownBy === undefined) return undefined;
  const { agentId } = shownBy;
  const name = known.agents.get(agentId) ?? TAB_WORDS.AGENT;
  const model = listed?.model ?? known.agentModels.get(agentId);
  const taskId = "taskId" in place ? place.taskId : undefined;

  const drawn =
    model === undefined
      ? { kind: ACTOR_KIND.AGENT, name, provider: undefined, state: ACTOR_STATE.REST }
      : agentActor({ model, status: listed?.status, turn: listed?.turn, face: listed?.face }, name);

  return { ...drawn, agentId, taskId };
}

function useShowerDoor(shower: Actor | undefined): (() => void) | undefined {
  const openPlace = useOpenPlace();

  if (openPlace === undefined || shower?.kind !== ACTOR_KIND.AGENT) return undefined;
  const { agentId, taskId } = shower;

  if (agentId === undefined) return undefined;

  return () =>
    openPlace({
      kind: LINK_DESTINATION.AGENT,
      ...(taskId === undefined ? undefined : { taskId: taskId }),
      agentId,
    });
}

export function PageCard({ place, page }: CardPage): React.JSX.Element {
  const now = useMinute();
  const shower = useShowerActor(page.shownBy, place);
  const openShower = useShowerDoor(shower);

  return (
    <HoverCard data-page-card="">
      <HoverCardHead
        glyph={<EntityGlyph kind={ENTITY_KIND.PAGE} />}
        name={page.title}
        sub={page.version > 1 ? `Version ${page.version}` : undefined}
        corner={<Time at={page.at} now={now} hint={false} />}
      />
      {shower === undefined ? null : (
        <ProvenanceRow verb={PROVENANCE_VERB.SHOWN} actor={shower} now={now} onOpen={openShower} />
      )}
      <PagePreview key={`${page.id}/${page.version}`} place={place} page={page} />
    </HoverCard>
  );
}

const UNNAMED_PAGE = "Page";

function shownName(name: string | undefined): string {
  return name === undefined || name === "" ? UNNAMED_PAGE : name;
}

export function PageNameCard({ name }: { name: string | undefined }): React.JSX.Element {
  return (
    <HoverCard data-page-card="">
      <HoverCardHead glyph={<EntityGlyph kind={ENTITY_KIND.PAGE} />} name={shownName(name)} />
    </HoverCard>
  );
}

export function PageNameSkeleton({ name }: { name: string | undefined }): React.JSX.Element {
  return (
    <HoverCardSkeleton
      glyph={<EntityGlyph kind={ENTITY_KIND.PAGE} />}
      name={shownName(name)}
      sub
      data-page-card=""
    />
  );
}
