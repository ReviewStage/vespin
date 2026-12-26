import { AGENT_MACHINE, type AgentSummary } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { CatalogModel } from "@repo/features/models-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  BANNER_LOOK,
  CircleCheckIcon,
  GLYPH_INK,
  GlyphSlot,
  LIST_ROW_TITLE_LINES,
  LIST_VARIANT,
  List,
  ListRow,
  MARK_PROVIDER,
  NoticeCard,
  ProviderMark,
  STATUS_TONE,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { type ReactNode, useMemo } from "react";
import { useDraftWriter } from "../composer-drafts.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { repositoryListsQuery, useHeld } from "../live-reads.js";
import { usePhoneRoom } from "../stage-room.js";
import { useTaskListCollections, useTaskListRowAs } from "../task-list-collections.js";
import type { ConnectFailure } from "./agent-model.js";
import { askChiefComposer } from "./chief-composer.js";
import { agentLeftOf } from "./chief-setup.js";
import {
  CHIEF_ASK_KIND,
  CHIEF_START,
  CHIEF_START_SHOWN,
  type ChiefAsk,
  type ChiefStartShown,
  chiefAsks,
  chiefStartShown,
  firstTaskAsk,
} from "./chief-welcome-model.js";
import { useConnectAgent } from "./connect-agent-banner.js";
import {
  type RepositoryMend,
  RepositoryMendDetail,
  useRepositoryMend,
} from "./no-repositories-banner.js";
import { useRepositoryChooser } from "./task-repository-menus.js";
import { agentDraftPlace } from "./use-agent-composer.js";

const NO_REPOSITORIES: readonly string[] = [];

const ASK_GLYPH = {
  [CHIEF_ASK_KIND.ISSUES]: <EntityGlyph kind={ENTITY_KIND.ISSUE} />,
  [CHIEF_ASK_KIND.PULL_REQUESTS]: <EntityGlyph kind={ENTITY_KIND.PULL_REQUEST} />,
  [CHIEF_ASK_KIND.RED_MAIN]: <GLYPH.CHECKS />,
  [CHIEF_ASK_KIND.DIGEST]: <EntityGlyph kind={ENTITY_KIND.AUTOMATION} />,
} as const satisfies Record<ChiefAsk["kind"], ReactNode>;

export interface ChiefStart {
  readonly shown: ChiefStartShown;
  readonly reading: boolean;
  readonly written: boolean;
  readonly unpaid: ConnectFailure | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  readonly mend: RepositoryMend | undefined;
  readonly repositoryLeft: boolean | undefined;
  readonly repositories: readonly string[];
}

export function useChiefStart(
  agent: Pick<AgentSummary, "id" | "model" | "machine">,
  models: readonly CatalogModel[] | undefined,
  modelsFailed: boolean,
  written: boolean,
  hears: boolean,
): ChiefStart {
  const collections = useTaskListCollections();
  const workspaceId = useTaskListRowAs(collections.agents, agent.id, (row) => row?.workspaceId);
  const chooser = useRepositoryChooser(hears ? workspaceId : undefined);
  const mend = useRepositoryMend(chooser);

  const repositoryLists = useHeld(repositoryListsQuery(hears ? chooser.scope : undefined));
  const listed = heldValue(repositoryLists);

  const unpaid = agentLeftOf(agent, models);

  const repositories = useMemo(
    () =>
      listed === undefined
        ? NO_REPOSITORIES
        : [...listed.repositories]
            .sort(
              (one, other) => (other.pushedAt ?? other.updatedAt) - (one.pushedAt ?? one.updatedAt),
            )
            .map((repository) => repository.fullName),
    [listed],
  );

  const repositoryLeft = listed === undefined ? undefined : mend !== undefined;

  const modelsUnread = models === undefined && agent.machine !== AGENT_MACHINE.DEVICE;

  const state = {
    agentLeft: modelsUnread ? undefined : unpaid !== undefined,
    repositoryLeft,
    written,
  };

  return {
    shown: hears ? chiefStartShown(state) : CHIEF_START_SHOWN.NONE,
    reading:
      hears &&
      ((modelsUnread && !modelsFailed) ||
        (chooser.scope !== undefined && repositoryLists.standing === HELD_STANDING.NEVER)),
    written,
    unpaid,
    models,
    mend,
    repositoryLeft,
    repositories,
  };
}

function useFill(agentId: string, taskId: string | null): (words: string) => void {
  const drafts = useDraftWriter();

  return (words) => {
    drafts.update(agentDraftPlace(taskId, agentId, undefined), (was) => ({ ...was, text: words }));
    askChiefComposer();
  };
}

function AskTitle({ ask }: { ask: ChiefAsk }): React.JSX.Element {
  return (
    <>
      {ask.lead}
      {ask.repository === undefined ? null : <ReplayPrivate>{ask.repository}</ReplayPrivate>}
      {ask.rest}
    </>
  );
}

function Asks({
  repositories,
  fill,
}: {
  repositories: readonly string[];
  fill: (words: string) => void;
}): React.JSX.Element {
  const narrow = usePhoneRoom();

  return (
    <List label={CHIEF_START.ASKS_TITLE} variant={LIST_VARIANT.CARD}>
      {chiefAsks(repositories).map((ask) => (
        <ListRow
          key={ask.kind}
          leading={ASK_GLYPH[ask.kind]}
          title={<AskTitle ask={ask} />}
          titleLines={narrow ? LIST_ROW_TITLE_LINES.TWO : LIST_ROW_TITLE_LINES.ONE}
          description={narrow ? undefined : ask.what}
          chevron
          onPress={() => fill(ask.words)}
        />
      ))}
    </List>
  );
}

const CONNECT_FIRST = "Send waits until it's connected.";

function AgentStep({
  models,
  unpaid,
}: {
  models: readonly CatalogModel[];
  unpaid: ConnectFailure;
}): React.JSX.Element {
  const connect = useConnectAgent(models, unpaid);

  return (
    <ListRow
      leading={<EntityGlyph kind={ENTITY_KIND.AGENT} />}
      title={CHIEF_START.AGENT}
      description={connect.offered.length === 1 ? CONNECT_FIRST : undefined}
      chevron
      onPress={() => connect.connect(connect.offered.length === 1 ? connect.offered[0] : undefined)}
    />
  );
}

function DoneStep({ title }: { title: string }): React.JSX.Element {
  return (
    <ListRow
      leading={
        <GlyphSlot ink={GLYPH_INK.COMPLETE}>
          <CircleCheckIcon />
        </GlyphSlot>
      }
      title={title}
      muted
    />
  );
}

function Checklist({
  start,
  fill,
}: {
  start: ChiefStart;
  fill: (words: string) => void;
}): React.JSX.Element {
  const { unpaid, models, mend, repositoryLeft, written } = start;
  const first = firstTaskAsk(start.repositories);

  return (
    <List label={CHIEF_START.SETUP_TITLE} variant={LIST_VARIANT.CARD}>
      {unpaid === undefined || models === undefined ? (
        <DoneStep title={CHIEF_START.AGENT} />
      ) : (
        <AgentStep models={models} unpaid={unpaid} />
      )}
      {repositoryLeft === false ? (
        <DoneStep title={CHIEF_START.GITHUB} />
      ) : mend === undefined ? null : (
        <ListRow
          leading={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
          title={mend.state.label}
          description={<RepositoryMendDetail mend={mend} />}
          descriptionWraps
          chevron
          onPress={mend.open}
        />
      )}
      {written ? (
        <DoneStep title={CHIEF_START.FIRST_TASK} />
      ) : (
        <ListRow
          leading={<EntityGlyph kind={ENTITY_KIND.PLAN} />}
          title={CHIEF_START.FIRST_TASK}
          description={<AskTitle ask={first} />}
          chevron
          onPress={() => fill(first.words)}
        />
      )}
    </List>
  );
}

function StartCard({ title, children }: { title: string; children: ReactNode }): React.JSX.Element {
  return (
    <div className="max-w-channel-card">
      <NoticeCard look={BANNER_LOOK.CARD} tone={STATUS_TONE.WORKING} title={title}>
        <div className="flex min-w-0 flex-col pt-control-gap">{children}</div>
      </NoticeCard>
    </div>
  );
}

export function ChiefStartCard({
  agentId,
  taskId,
  start,
}: {
  agentId: string;
  taskId: string | null;
  start: ChiefStart;
}): React.JSX.Element | null {
  const fill = useFill(agentId, taskId);

  if (start.shown === CHIEF_START_SHOWN.NONE) return null;
  const checklist = start.shown === CHIEF_START_SHOWN.CHECKLIST;

  return (
    <StartCard title={checklist ? CHIEF_START.SETUP_TITLE : CHIEF_START.ASKS_TITLE}>
      {checklist ? (
        <Checklist start={start} fill={fill} />
      ) : (
        <Asks repositories={start.repositories} fill={fill} />
      )}
    </StartCard>
  );
}
